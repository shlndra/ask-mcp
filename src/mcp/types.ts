export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcSuccess {
  jsonrpc: "2.0";
  id: string | number | null;
  result: unknown;
}

export interface JsonRpcError {
  jsonrpc: "2.0";
  id: string | number | null;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcError;

export interface MCPToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export interface MCPResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface MCPPromptDefinition {
  name: string;
  description: string;
  arguments: Array<{ name: string; description: string; required?: boolean }>;
}

export interface CorpusDocument {
  id: string;
  title: string;
  path?: string;
  content: string;
}

export interface Corpus {
  id: string;
  label: string;
  description: string;
  sampleQuestions: string[];
  documents: CorpusDocument[];
}

export interface IndexedChunk {
  id: string;
  docId: string;
  docTitle: string;
  section: string;
  text: string;
  startChar: number;
  endChar: number;
  terms: Map<string, number>;
  length: number;
}

export interface SearchHit {
  rank: number;
  chunkId: string;
  docId: string;
  docTitle: string;
  section: string;
  text: string;
  startChar: number;
  endChar: number;
  bm25Score: number;
  cosineScore: number;
  rrfScore: number;
  matchedTerms: string[];
}

export interface GroundedAnswerResult {
  question: string;
  corpus: string;
  abstained: boolean;
  abstainReason: string | null;
  answer: string;
  groundedness: number;
  sources: Array<{
    citation: number;
    docId: string;
    docTitle: string;
    section: string;
    excerpt: string;
    bm25Score: number;
    cosineScore: number;
    rrfScore: number;
  }>;
  followUpSuggestions: string[];
}
