import { DEFAULT_COD_FISCAL_TITLE } from '../dto/law-advisor.constants.js';
import { LawDocumentKey } from '../dto/law-advisor.enums.js';
import type { LawIngestionOptions } from '../dto/law-advisor.types.js';

function requireFlagValue(flag: string, value: string | undefined): string {
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for CLI option ${flag}`);
  }
  return value;
}

export function parseIngestCliArgs(
  argv: string[],
  defaultUrl: string,
): LawIngestionOptions {
  const options: LawIngestionOptions = {
    key: LawDocumentKey.CodFiscal,
    title: DEFAULT_COD_FISCAL_TITLE,
    sourceUrl: defaultUrl,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (arg === '--url') {
      options.sourceUrl = requireFlagValue(arg, argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg === '--file') {
      options.filePath = requireFlagValue(arg, argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg === '--key') {
      options.key = requireFlagValue(arg, argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg === '--title') {
      options.title = requireFlagValue(arg, argv[i + 1]);
      i += 1;
      continue;
    }
    throw new Error(`Unknown CLI option: ${arg}`);
  }

  return options;
}
