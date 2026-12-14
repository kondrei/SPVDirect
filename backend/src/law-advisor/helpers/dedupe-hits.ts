import { MAX_CHUNKS_PER_ARTICLE } from '../dto/law-advisor.constants.js';
import type { HybridSearchHit } from '../dto/law-advisor.types.js';

export function stripChunkLocationPrefix(content: string): string {
  return content.replace(/^\[[^\n]+\]\n/, '').trim();
}

function normalizeForOverlap(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim().toLowerCase();
}

function isRedundantBody(candidateBody: string, keptBody: string): boolean {
  const normCandidate = normalizeForOverlap(candidateBody);
  const normKept = normalizeForOverlap(keptBody);
  if (!normCandidate || !normKept) return false;
  if (normKept.includes(normCandidate) || normCandidate.includes(normKept)) {
    return true;
  }

  const candidateLines = candidateBody
    .split('\n')
    .map((line) => normalizeForOverlap(line))
    .filter((line) => line.length >= 25);
  if (candidateLines.length === 0) return false;

  const keptSet = new Set(
    keptBody
      .split('\n')
      .map((line) => normalizeForOverlap(line))
      .filter((line) => line.length >= 25),
  );
  const sharedCount = candidateLines.filter((line) => keptSet.has(line)).length;
  return sharedCount / candidateLines.length >= 0.8;
}

function buildBucketKey(hit: HybridSearchHit): string {
  const kind = hit.isMethodologicalNorm ? 'norm' : 'law';
  return `${hit.documentId}:${hit.articleRef ?? ''}:${kind}`;
}

function canAcceptHit(
  hit: HybridSearchHit,
  cleanBody: string,
  maxPerArticle: number,
  seenHashes: Set<string>,
  articleCounts: Map<string, number>,
  keptBodiesByArticle: Map<string, string[]>,
): boolean {
  if (!cleanBody) return false;
  if (hit.contentHash && seenHashes.has(hit.contentHash)) return false;

  const bucketKey = buildBucketKey(hit);
  const existingBodies = keptBodiesByArticle.get(bucketKey) ?? [];
  if (existingBodies.some((prev) => isRedundantBody(cleanBody, prev))) {
    return false;
  }

  if (hit.articleRef !== null) {
    const count = articleCounts.get(bucketKey) ?? 0;
    if (count >= maxPerArticle) return false;
    articleCounts.set(bucketKey, count + 1);
  }

  if (hit.contentHash) {
    seenHashes.add(hit.contentHash);
  }
  keptBodiesByArticle.set(bucketKey, [...existingBodies, cleanBody]);
  return true;
}

export function dedupeHits(
  hits: readonly HybridSearchHit[],
  limit: number,
  maxPerArticle: number = MAX_CHUNKS_PER_ARTICLE,
): HybridSearchHit[] {
  const seenHashes = new Set<string>();
  const articleCounts = new Map<string, number>();
  const keptBodiesByArticle = new Map<string, string[]>();
  const kept: HybridSearchHit[] = [];

  for (const hit of hits) {
    if (kept.length >= limit) break;
    const cleanBody = stripChunkLocationPrefix(hit.content);
    if (
      canAcceptHit(
        hit,
        cleanBody,
        maxPerArticle,
        seenHashes,
        articleCounts,
        keptBodiesByArticle,
      )
    ) {
      kept.push(hit);
    }
  }

  return kept;
}
