export enum LlmProvider {
  Gemini = 'gemini',
}

export enum EmbeddingProviderName {
  Gemini = 'gemini',
}

export enum LawDocumentKey {
  CodFiscal = 'cod_fiscal',
}

export enum LawAdvisorOperation {
  GenerateAnswer = 'generateContent',
  StreamAnswer = 'generateContentStream',
  EmbedText = 'embedContent',
  BatchEmbedTexts = 'batchEmbedContents',
}

export enum LawAdvisorStreamEvent {
  Chunk = 'chunk',
  Done = 'done',
  Error = 'error',
}

export enum LawIngestionOutcome {
  Unchanged = 'unchanged',
  Reindexed = 'reindexed',
  DryRun = 'dry_run',
  Failed = 'failed',
}

/** Which act a chunk comes from: the Code itself or its methodological norms. */
export enum LawCode {
  CodFiscal = 'Legea nr. 227/2015',
  NormeMetodologice = 'H.G. nr. 1/2016',
}

export enum LawAdvisorMessageRole {
  User = 'user',
  Advisor = 'advisor',
}

