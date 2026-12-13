#!/usr/bin/env node
// Cross-vendor verification script (Stop hook for Antigravity & Claude Code, and direct CLI).
// When backend or frontend code has uncommitted changes, runs:
//   Backend:  related unit tests via `vitest related` (or full suite when config/setup/renamed/deleted files changed), oxlint, SonarJS ESLint on changed .ts files
//   Frontend: related unit tests via `vitest related` (or full suite when config/setup/renamed/deleted files changed), typecheck, oxlint, SonarJS ESLint on changed .ts/.tsx files
// Caches the passing working-tree fingerprint per repo root in os.tmpdir() so repeated Stop hook runs on an unchanged tree exit immediately.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BUFFER = 10 * 1024 * 1024;
const FULL_SUITE_SRC_FILES = new Set(['frontend/src/test/setup.ts']);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(scriptDir, '..');

const modeArg = process.argv.find((arg) => arg.startsWith('--mode='));
const mode = modeArg ? modeArg.slice('--mode='.length) : 'cli';
const noCache = process.argv.includes('--no-cache');

function readStdinJson() {
  if (mode === 'cli' || process.stdin.isTTY) {
    return {};
  }
  try {
    const raw = readFileSync(0, 'utf8').trim();
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

function resolveGitRoot(candidate) {
  if (!candidate || !existsSync(candidate)) {
    return defaultRoot;
  }
  const res = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: candidate,
    encoding: 'utf8',
    shell: false,
    maxBuffer: MAX_BUFFER,
  });
  const topLevel = res.status === 0 ? (res.stdout || '').trim() : '';
  return topLevel && existsSync(topLevel) ? topLevel : defaultRoot;
}

function parsePorcelainZPaths(stdout) {
  const tokens = stdout.split('\0');
  const paths = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.length < 4) continue;
    const status = token.slice(0, 2);
    paths.push(token.slice(3));
    // In `git status --porcelain -z`, renames (R) and copies (C) emit a second
    // NUL-terminated token for the original path right after the destination path.
    // For renames, keep the old path too so tests fall back to the full suite.
    if (status.includes('R') || status.includes('C')) {
      i += 1;
      if (status.includes('R') && tokens[i]) {
        paths.push(tokens[i]);
      }
    }
  }
  return paths;
}

function gitStatusPorcelainZ(root, pathspecs, extraArgs = []) {
  return spawnSync(
    'git',
    ['status', '--porcelain', '-z', ...extraArgs, '--', ...pathspecs],
    { cwd: root, encoding: 'utf8', shell: false, maxBuffer: MAX_BUFFER },
  );
}

function tailOutput(text, maxLines = 40) {
  const lines = text
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('npm notice'));
  return lines.slice(-maxLines).join('\n').trim();
}

function formatOutcome(res) {
  if (typeof res.status === 'number') return `exit ${res.status}`;
  if (res.signal) return `signal ${res.signal}`;
  return 'spawn error';
}

function runNpm(pkgDir, args) {
  if (process.platform === 'win32') {
    const comspec = process.env.ComSpec || 'cmd.exe';
    return spawnSync(comspec, ['/d', '/s', '/c', 'npm', ...args], {
      cwd: pkgDir,
      encoding: 'utf8',
      shell: false,
      maxBuffer: MAX_BUFFER,
    });
  }
  return spawnSync('npm', args, {
    cwd: pkgDir,
    encoding: 'utf8',
    shell: false,
    maxBuffer: MAX_BUFFER,
  });
}

function runEslint(pkgDir, files) {
  const eslintBin = path.join(pkgDir, 'node_modules', 'eslint', 'bin', 'eslint.js');
  if (!existsSync(eslintBin)) {
    return { status: 1, stdout: '', stderr: `ESLint binary not found at ${eslintBin}` };
  }
  return spawnSync(
    process.execPath,
    [eslintBin, '--max-warnings', '0', ...files],
    { cwd: pkgDir, encoding: 'utf8', shell: false, maxBuffer: MAX_BUFFER },
  );
}

function runVitestRelated(pkgDir, files) {
  const vitestBin = path.join(pkgDir, 'node_modules', 'vitest', 'vitest.mjs');
  if (!existsSync(vitestBin)) {
    return runNpm(pkgDir, ['test', '--silent']);
  }
  return spawnSync(
    process.execPath,
    [vitestBin, 'related', '--run', '--passWithNoTests', ...files],
    { cwd: pkgDir, encoding: 'utf8', shell: false, maxBuffer: MAX_BUFFER },
  );
}

function computeTreeFingerprint(root, changedPaths) {
  const hash = createHash('sha256');
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    shell: false,
    maxBuffer: MAX_BUFFER,
  });
  if (head.status !== 0 || head.error) return null;
  hash.update('HEAD:');
  hash.update(head.stdout || '');

  for (const args of [
    ['status', '--porcelain', '-z', '--untracked-files=all', '--', 'backend', 'frontend'],
    ['diff', '--', 'backend', 'frontend'],
    ['diff', '--cached', '--', 'backend', 'frontend'],
  ]) {
    const res = spawnSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      shell: false,
      maxBuffer: MAX_BUFFER,
    });
    if (res.status !== 0 || res.error) return null;
    hash.update('\0');
    hash.update(res.stdout || '');
  }

  for (const rel of [...changedPaths].sort()) {
    const abs = path.join(root, rel);
    const stat = statSync(abs, { throwIfNoEntry: false });
    hash.update('\0FILE:');
    hash.update(rel);
    if (stat?.isFile()) {
      hash.update(':');
      hash.update(readFileSync(abs));
    } else {
      hash.update(':MISSING');
    }
  }

  return hash.digest('hex');
}

function cacheFileForRoot(root) {
  const key = createHash('sha256').update(root).digest('hex').slice(0, 16);
  return path.join(os.tmpdir(), `spvdirect-verify-changes-${key}.json`);
}

function readCachedFingerprint(root) {
  try {
    const file = cacheFileForRoot(root);
    if (!existsSync(file)) return null;
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return typeof data?.fingerprint === 'string' ? data.fingerprint : null;
  } catch {
    return null;
  }
}

function writeCachedFingerprint(root, fingerprint) {
  try {
    writeFileSync(cacheFileForRoot(root), JSON.stringify({ fingerprint }), 'utf8');
  } catch {
    // Cache is best-effort only.
  }
}

function writeOut(fd, text) {
  writeFileSync(fd, text, 'utf8');
}

function main() {
  const input = readStdinJson();

  // In Antigravity, don't block stop if the user canceled or the loop hit an error/limit.
  if (
    mode === 'antigravity' &&
    typeof input.terminationReason === 'string' &&
    input.terminationReason !== '' &&
    input.terminationReason !== 'NO_TOOL_CALL'
  ) {
    writeOut(1, '{}\n');
    return 0;
  }

  const candidateRoot =
    (mode === 'antigravity' && typeof input.cwd === 'string' && input.cwd) ||
    (mode === 'claude' && process.env.CLAUDE_PROJECT_DIR) ||
    defaultRoot;
  const root = resolveGitRoot(candidateRoot);

  const failures = [];

  function recordFailure(label, res) {
    const output = tailOutput(
      [res.stdout || '', res.stderr || ''].filter(Boolean).join('\n'),
    );
    const body = [output, res.error?.message || ''].filter(Boolean).join('\n');
    failures.push(`--- ${label} (${formatOutcome(res)}) ---\n${body}`);
  }

  function listChangedPaths(pathspecs, label) {
    const res = gitStatusPorcelainZ(root, pathspecs, ['--untracked-files=all']);
    if (res.status !== 0 || res.error) {
      recordFailure(label, res);
      return null;
    }
    return parsePorcelainZPaths(res.stdout || '');
  }

  function checkSonarLint(pkg, folders, extPattern) {
    const paths = listChangedPaths(
      folders.map((f) => `${pkg}/${f}`),
      `${pkg}: git status`,
    );
    if (!paths) return;
    const prefix = `${pkg}/`;
    const folderPrefixes = folders.map((f) => `${pkg}/${f}/`);
    const files = paths
      .filter((p) => folderPrefixes.some((fp) => p.startsWith(fp)))
      .filter((p) => extPattern.test(p))
      .filter((p) => statSync(path.join(root, p), { throwIfNoEntry: false })?.isFile())
      .map((p) => p.slice(prefix.length));
    if (files.length === 0) return;
    const res = runEslint(path.join(root, pkg), files);
    if (res.status !== 0 || res.error) {
      recordFailure(`${pkg}: eslint (SonarJS) on changed files`, res);
    }
  }

  const backendTriggers = [
    'backend/src',
    'backend/test',
    'backend/package.json',
    'backend/tsconfig.json',
    'backend/tsconfig.build.json',
    'backend/vitest.config.ts',
    'backend/.oxlintrc.json',
    'backend/eslint.config.mjs',
  ];

  const backendPaths = listChangedPaths(backendTriggers, 'backend: git status');
  const backendRelevant =
    backendPaths?.filter((p) => !p.endsWith('/AGENTS.md') && !p.endsWith('/CLAUDE.md')) ?? [];
  const backendChanged = backendRelevant.length > 0;

  const frontendTriggers = [
    'frontend/src',
    'frontend/package.json',
    'frontend/tsconfig.json',
    'frontend/tsconfig.app.json',
    'frontend/tsconfig.node.json',
    'frontend/vite.config.ts',
    'frontend/.oxlintrc.json',
    'frontend/eslint.config.mjs',
  ];

  const frontendPaths = listChangedPaths(frontendTriggers, 'frontend: git status');
  const frontendRelevant =
    frontendPaths?.filter((p) => !p.endsWith('/AGENTS.md') && !p.endsWith('/CLAUDE.md')) ?? [];
  const frontendChanged = frontendRelevant.length > 0;

  const allRelevant = [...backendRelevant, ...frontendRelevant];
  const fingerprint =
    !noCache && allRelevant.length > 0 && failures.length === 0
      ? computeTreeFingerprint(root, allRelevant)
      : null;

  if (fingerprint && readCachedFingerprint(root) === fingerprint) {
    if (mode === 'antigravity') {
      writeOut(1, '{}\n');
    } else if (mode === 'cli') {
      writeOut(1, 'verify-changes: all checks passed (cached).\n');
    }
    return 0;
  }

  function runPackageTests(pkg, relevantPaths) {
    const pkgDir = path.join(root, pkg);
    const srcPrefix = `${pkg}/src/`;
    const hasNonSrcChange = relevantPaths.some(
      (p) => !p.startsWith(srcPrefix) || FULL_SUITE_SRC_FILES.has(p),
    );
    const hasDeletedFile = relevantPaths.some(
      (p) => !statSync(path.join(root, p), { throwIfNoEntry: false })?.isFile(),
    );
    if (!hasNonSrcChange && !hasDeletedFile) {
      const relFiles = relevantPaths.map((p) => p.slice(`${pkg}/`.length));
      const res = runVitestRelated(pkgDir, relFiles);
      if (res.status !== 0 || res.error) {
        recordFailure(`${pkg}: vitest related`, res);
      }
      return;
    }
    const testRes = runNpm(pkgDir, ['test', '--silent']);
    if (testRes.status !== 0 || testRes.error) {
      recordFailure(`${pkg}: npm test`, testRes);
    }
  }

  if (backendChanged) {
    const backendDir = path.join(root, 'backend');
    runPackageTests('backend', backendRelevant);
    const lintRes = runNpm(backendDir, ['run', 'lint', '--silent']);
    if (lintRes.status !== 0 || lintRes.error) recordFailure('backend: npm run lint', lintRes);
    checkSonarLint('backend', ['src', 'test'], /\.ts$/);
  }

  if (frontendChanged) {
    const frontendDir = path.join(root, 'frontend');
    runPackageTests('frontend', frontendRelevant);
    const typecheckRes = runNpm(frontendDir, ['run', 'typecheck', '--silent']);
    if (typecheckRes.status !== 0 || typecheckRes.error) {
      recordFailure('frontend: npm run typecheck', typecheckRes);
    }
    const lintRes = runNpm(frontendDir, ['run', 'lint', '--silent']);
    if (lintRes.status !== 0 || lintRes.error) recordFailure('frontend: npm run lint', lintRes);
    checkSonarLint('frontend', ['src'], /\.(ts|tsx)$/);
  }

  if (failures.length === 0) {
    if (fingerprint) {
      writeCachedFingerprint(root, fingerprint);
    }
    if (mode === 'antigravity') {
      writeOut(1, '{}\n');
    } else if (mode === 'cli') {
      writeOut(1, 'verify-changes: all checks passed.\n');
    }
    return 0;
  }

  const failureText =
    'Verification failed. Per AGENTS.md, code review, unit tests, typecheck and lint (including npm run lint:sonar) must pass before finishing.\n' +
    failures.join('\n\n') +
    '\n';

  if (mode === 'antigravity') {
    if (input.continuationActive === true) {
      writeOut(1, JSON.stringify({ decision: 'stop' }) + '\n');
    } else {
      writeOut(
        1,
        JSON.stringify({ decision: 'continue', reason: failureText }) + '\n',
      );
    }
    return 0;
  }

  if (mode === 'claude') {
    if (input.stop_hook_active === true) {
      writeOut(
        1,
        JSON.stringify({
          systemMessage:
            'verify-changes: tests, typecheck, lint or the SonarJS lint are still failing. Run npm test / npm run typecheck / npm run lint / npm run lint:sonar.',
        }) + '\n',
      );
      return 0;
    }
    writeOut(2, failureText);
    return 2;
  }

  writeOut(2, failureText);
  return 1;
}

process.exitCode = main();
