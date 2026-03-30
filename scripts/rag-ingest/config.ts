import { homedir } from "node:os";
import path from "node:path";

function readNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) {
    return fallback;
  }
  return n;
}

function readPositiveInt(raw: string | undefined, fallback: number): number {
  const n = readNonNegativeInt(raw, fallback);
  return n <= 0 ? fallback : n;
}

/** Matches rag-engine defaults in extensions/rag-engine/index.ts */
export const DEFAULT_QDRANT_URL = process.env.RAG_QDRANT_URL ?? "http://localhost:6333";
export const DEFAULT_COLLECTION = process.env.RAG_COLLECTION ?? "tech-knowledge";
export const DEFAULT_OLLAMA_URL = process.env.RAG_OLLAMA_URL ?? "http://127.0.0.1:11434";
export const DEFAULT_EMBED_MODEL = process.env.RAG_EMBED_MODEL ?? "bge-m3";

export const CHUNK_SIZE = 1500;
export const CHUNK_OVERLAP = 200;
export const MAX_FILE_BYTES = 50 * 1024;
export const BATCH_EMBED = readPositiveInt(process.env.RAG_INGEST_BATCH_EMBED, 10);
export const EMBED_CONCURRENCY = readPositiveInt(process.env.RAG_INGEST_EMBED_CONCURRENCY, 3);

/** Log `progress: i/total ...` every N completed files (1-based). */
export const PROGRESS_EVERY = readPositiveInt(process.env.RAG_INGEST_PROGRESS_EVERY, 200);
/** Persist `~/.openclaw/rag-ingest-cache.json` every N completed files (1-based). */
export const CHECKPOINT_EVERY = readPositiveInt(process.env.RAG_INGEST_CHECKPOINT_EVERY, 200);

export const DEFAULT_BASE = path.join(homedir(), "Documents", "workspace-sleekflow");
export const CACHE_FILE = path.join(homedir(), ".openclaw", "rag-ingest-cache.json");

export function expandBaseDir(raw: string): string {
  if (raw.startsWith("~/")) {
    return path.join(homedir(), raw.slice(2));
  }
  return path.resolve(raw);
}
