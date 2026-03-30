#!/usr/bin/env node
/**
 * Batch-ingest workspace-sleekflow repos into Qdrant (tech-knowledge) for rag_search.
 *
 * Usage:
 *   pnpm exec tsx scripts/rag-ingest-codebase.ts
 *   pnpm exec tsx scripts/rag-ingest-codebase.ts --dry-run
 *   pnpm exec tsx scripts/rag-ingest-codebase.ts --force
 *   pnpm exec tsx scripts/rag-ingest-codebase.ts --dry-run --max-files 50
 *
 * Environment (optional):
 *   RAG_QDRANT_URL, RAG_COLLECTION, RAG_OLLAMA_URL, RAG_EMBED_MODEL
 *   RAG_INGEST_BASE — default workspace root instead of ~/Documents/workspace-sleekflow
 *   RAG_INGEST_MAX_FILES — same as --max-files (CLI wins)
 *   RAG_INGEST_BATCH_EMBED, RAG_INGEST_EMBED_CONCURRENCY
 *   RAG_INGEST_PROGRESS_EVERY, RAG_INGEST_CHECKPOINT_EVERY
 */

import process from "node:process";
import {
  CACHE_FILE,
  CHECKPOINT_EVERY,
  DEFAULT_BASE,
  PROGRESS_EVERY,
  expandBaseDir,
} from "./rag-ingest/config.js";
import {
  diffAgainstCache,
  diffInScope,
  loadCache,
  saveCache,
  sha256File,
  type RagIngestCache,
} from "./rag-ingest/hasher.js";
import {
  createIngester,
  deleteBySource,
  ensureCollection,
  ingestOneFile,
} from "./rag-ingest/ingester.js";
import { scanWorkspace } from "./rag-ingest/scanner.js";

function printHelp(): void {
  console.log(`Usage: rag-ingest-codebase [--dry-run] [--force] [--base DIR] [--max-files N]

Ingest scanned text files into Qdrant for rag_search.

Options:
  --dry-run       Scan + hash only; no Qdrant/Ollama calls
  --force         Re-index every scanned file; drop stale Qdrant points for deleted files (full mode only)
  --base DIR      Workspace root (default: ~/Documents/workspace-sleekflow or RAG_INGEST_BASE)
  --max-files N   Only process the first N files after sort (trial / smoke). 0 = no limit.

Environment:
  RAG_QDRANT_URL           Qdrant REST URL (default: http://localhost:6333)
  RAG_COLLECTION           Collection name (default: tech-knowledge)
  RAG_OLLAMA_URL           Ollama base URL (default: http://127.0.0.1:11434)
  RAG_EMBED_MODEL          Embedding model (default: bge-m3)
  RAG_INGEST_BASE          Default --base directory
  RAG_INGEST_MAX_FILES     Default --max-files (non-negative integer)
  RAG_INGEST_BATCH_EMBED   Chunks per Ollama /api/embed call (default: 10)
  RAG_INGEST_EMBED_CONCURRENCY  Parallel embed batches (default: 3)
  RAG_INGEST_PROGRESS_EVERY     Log progress every N files (default: 200)
  RAG_INGEST_CHECKPOINT_EVERY   Write cache every N files (default: 200)`);
}

function parseMaxFilesFromEnv(): number {
  const raw = process.env.RAG_INGEST_MAX_FILES;
  if (raw === undefined || raw === "") {
    return 0;
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) {
    return 0;
  }
  return n;
}

function parseArgs(argv: string[]): {
  dryRun: boolean;
  force: boolean;
  base: string;
  maxFiles: number;
} {
  let dryRun = false;
  let force = false;
  let maxFiles = parseMaxFilesFromEnv();
  let base =
    process.env.RAG_INGEST_BASE !== undefined && process.env.RAG_INGEST_BASE !== ""
      ? expandBaseDir(process.env.RAG_INGEST_BASE)
      : DEFAULT_BASE;

  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") {
      dryRun = true;
    } else if (a === "--force") {
      force = true;
    } else if (a === "--base" && argv[i + 1]) {
      base = expandBaseDir(argv[++i]!);
    } else if (a === "--max-files" && argv[i + 1]) {
      const n = Number.parseInt(argv[++i]!, 10);
      maxFiles = Number.isFinite(n) && n >= 0 ? n : 0;
    } else if (a === "--help" || a === "-h") {
      printHelp();
      process.exit(0);
    }
  }
  return { dryRun, force, base, maxFiles };
}

async function maybeProgressAndCheckpoint(
  index1Based: number,
  total: number,
  lastFileChunks: number,
  accumulatedChunks: number,
  cache: RagIngestCache,
): Promise<void> {
  if (index1Based % PROGRESS_EVERY === 0 || index1Based === total) {
    console.log(
      `[rag-ingest] progress: ${index1Based}/${total} files, lastChunks=${lastFileChunks}, totalChunks=${accumulatedChunks}`,
    );
  }
  if (index1Based % CHECKPOINT_EVERY === 0 || index1Based === total) {
    await saveCache(CACHE_FILE, cache);
  }
}

function logFatalError(err: unknown): void {
  if (!(err instanceof Error)) {
    console.error("[rag-ingest] fatal:", err);
    return;
  }

  console.error(`[rag-ingest] fatal: ${err.message}`);
  let cause: unknown = err.cause;
  while (cause instanceof Error) {
    console.error(`[rag-ingest] caused by: ${cause.message}`);
    cause = cause.cause;
  }
  if (cause !== undefined) {
    console.error("[rag-ingest] caused by:", cause);
  }
}

async function main(): Promise<void> {
  const { dryRun, force, base, maxFiles } = parseArgs(process.argv);
  const subsetMode = maxFiles > 0;

  console.log(`[rag-ingest] base: ${base}`);
  let scanned = scanWorkspace(base);
  const totalBeforeLimit = scanned.length;
  if (subsetMode) {
    scanned = scanned.slice(0, maxFiles);
    console.log(
      `[rag-ingest] --max-files ${maxFiles}: processing ${scanned.length} of ${totalBeforeLimit} scanned files (subset mode: no global removed-file purge)`,
    );
  } else {
    console.log(`[rag-ingest] scanned ${scanned.length} files across repos`);
  }

  const hashEntries = await Promise.all(
    scanned.map(async (f) => [f.source, await sha256File(f.absolutePath)] as const),
  );
  const current = new Map(hashEntries);

  if (dryRun) {
    const high = scanned.filter((s) => s.priority === "high").length;
    console.log(`[rag-ingest] dry-run: ${high} high-priority, ${scanned.length - high} normal`);
    console.log(`[rag-ingest] dry-run: ${new Set(scanned.map((s) => s.repo)).size} repo roots`);
    process.exit(0);
  }

  const cache = await loadCache(CACHE_FILE);
  const { client, collection, ollamaUrl, embedModel } = createIngester();
  await ensureCollection(client, collection);

  if (force) {
    if (!subsetMode) {
      for (const k of Object.keys(cache.files)) {
        if (!current.has(k)) {
          await deleteBySource(client, collection, k);
          delete cache.files[k];
        }
      }
    }
    let totalChunks = 0;
    let ingestedFiles = 0;
    let idx = 0;
    for (const file of scanned) {
      await deleteBySource(client, collection, file.source);
      const { chunks } = await ingestOneFile(client, file, { collection, ollamaUrl, embedModel });
      idx++;
      if (chunks > 0) {
        totalChunks += chunks;
        ingestedFiles++;
      }
      cache.files[file.source] = current.get(file.source)!;
      await maybeProgressAndCheckpoint(idx, scanned.length, chunks, totalChunks, cache);
    }
    await saveCache(CACHE_FILE, cache);
    console.log(
      `[rag-ingest] force done: ${ingestedFiles} files, ${totalChunks} chunks, collection=${collection}`,
    );
    return;
  }

  const d = subsetMode
    ? { removed: [] as string[], ...diffInScope(current, cache) }
    : diffAgainstCache(current, cache);

  if (!subsetMode) {
    for (const source of d.removed) {
      await deleteBySource(client, collection, source);
      delete cache.files[source];
    }
  }
  console.log(`[rag-ingest] removed-from-disk qdrant deletes: ${d.removed.length}`);

  const newOrChangedSet = new Set(d.newOrChanged);
  const toIngest = scanned.filter((f) => newOrChangedSet.has(f.source));

  let totalChunks = 0;
  let ingestedFiles = 0;
  let idx = 0;
  for (const file of toIngest) {
    const hadPrior = cache.files[file.source] !== undefined;
    if (hadPrior) {
      await deleteBySource(client, collection, file.source);
    }
    const { chunks } = await ingestOneFile(client, file, { collection, ollamaUrl, embedModel });
    idx++;
    if (chunks > 0) {
      totalChunks += chunks;
      ingestedFiles++;
    }
    cache.files[file.source] = current.get(file.source)!;
    await maybeProgressAndCheckpoint(idx, toIngest.length, chunks, totalChunks, cache);
  }

  for (const f of scanned) {
    cache.files[f.source] = current.get(f.source)!;
  }

  await saveCache(CACHE_FILE, cache);
  console.log(
    `[rag-ingest] done: ${ingestedFiles} files upserted, ${totalChunks} new chunks, unchanged=${d.unchanged.length}, collection=${collection}`,
  );
}

main().catch((err) => {
  logFatalError(err);
  process.exit(1);
});
