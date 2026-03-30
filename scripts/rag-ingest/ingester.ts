import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { QdrantClient } from "@qdrant/js-client-rest";
import {
  BATCH_EMBED,
  CHUNK_OVERLAP,
  CHUNK_SIZE,
  DEFAULT_COLLECTION,
  DEFAULT_EMBED_MODEL,
  DEFAULT_OLLAMA_URL,
  DEFAULT_QDRANT_URL,
  EMBED_CONCURRENCY,
} from "./config.js";
import { makeWellFormed } from "./canonical.js";
import type { ScannedFile } from "./scanner.js";

function chunkBody(text: string, chunkSize: number, overlap: number): string[] {
  const codePoints = Array.from(makeWellFormed(text));
  if (codePoints.length === 0) {
    return [];
  }
  const chunks: string[] = [];
  const step = Math.max(1, chunkSize - overlap);
  let start = 0;
  while (start < codePoints.length) {
    const end = Math.min(start + chunkSize, codePoints.length);
    chunks.push(codePoints.slice(start, end).join(""));
    start += step;
  }
  return chunks;
}

async function embedBatch(ollamaUrl: string, model: string, inputs: string[]): Promise<number[][]> {
  const wellFormedInputs = inputs.map((input) => makeWellFormed(input));
  const res = await fetch(`${ollamaUrl}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, input: wellFormedInputs }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Ollama embed failed: ${res.status} ${errText}`);
  }
  const data = (await res.json()) as { embeddings?: number[][] };
  const out = data.embeddings;
  if (!out || out.length !== wellFormedInputs.length) {
    throw new Error(
      `Ollama embed: expected ${wellFormedInputs.length} vectors, got ${out?.length ?? 0}`,
    );
  }
  return out;
}

async function runWithConcurrency<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = Array.from({ length: tasks.length }) as T[];
  let i = 0;
  async function worker(): Promise<void> {
    while (true) {
      const idx = i++;
      if (idx >= tasks.length) {
        return;
      }
      results[idx] = await tasks[idx]!();
    }
  }
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function ensureCollection(client: QdrantClient, collection: string): Promise<void> {
  const cols = await client.getCollections();
  const exists = cols.collections.some((c) => c.name === collection);
  if (!exists) {
    await client.createCollection(collection, {
      vectors: { size: 1024, distance: "Cosine" },
    });
    await client.createPayloadIndex(collection, {
      field_name: "source",
      field_schema: "keyword",
    });
    await client.createPayloadIndex(collection, {
      field_name: "created_at",
      field_schema: "integer",
    });
  }
}

export async function deleteBySource(
  client: QdrantClient,
  collection: string,
  source: string,
): Promise<void> {
  const id = makeWellFormed(source);
  await client.delete(collection, {
    filter: {
      must: [{ key: "source", match: { value: id } }],
    },
  });
}

export async function ingestOneFile(
  client: QdrantClient,
  file: ScannedFile,
  opts: { collection: string; ollamaUrl: string; embedModel: string },
): Promise<{ chunks: number }> {
  const safeSource = file.source;
  const safeRepo = file.repo;
  let raw: string;
  try {
    raw = await fs.readFile(file.absolutePath, "utf8");
  } catch {
    return { chunks: 0 };
  }

  const bodyChunks = chunkBody(raw, CHUNK_SIZE, CHUNK_OVERLAP);
  if (bodyChunks.length === 0) {
    return { chunks: 0 };
  }

  const prefixed = bodyChunks.map((c) => makeWellFormed(`// File: ${safeSource}\n\n${c}`));
  const batches: string[][] = [];
  for (let b = 0; b < prefixed.length; b += BATCH_EMBED) {
    batches.push(prefixed.slice(b, b + BATCH_EMBED));
  }

  const embedTasks = batches.map(
    (batch) => () => embedBatch(opts.ollamaUrl, opts.embedModel, batch),
  );
  let embeddedGroups: number[][][];
  try {
    embeddedGroups = await runWithConcurrency(embedTasks, EMBED_CONCURRENCY);
  } catch (err) {
    throw new Error(
      `[rag-ingest] embed failed for ${safeSource} (${prefixed.length} chunks, model=${opts.embedModel})`,
      { cause: err },
    );
  }
  const vectors = embeddedGroups.flat();

  const now = Date.now();
  const ext = path.extname(file.absolutePath).toLowerCase() || "none";
  const points = vectors.map((vector, idx) => ({
    id: randomUUID(),
    vector,
    payload: {
      text: prefixed[idx] ?? "",
      source: safeSource,
      created_at: now,
      repo: safeRepo,
      file_ext: ext,
      priority: file.priority,
    },
  }));

  try {
    await client.upsert(opts.collection, { points });
  } catch (err) {
    throw new Error(
      `[rag-ingest] upsert failed for ${safeSource} (${points.length} points, collection=${opts.collection})`,
      { cause: err },
    );
  }
  return { chunks: points.length };
}

export function createIngester(): {
  client: QdrantClient;
  collection: string;
  ollamaUrl: string;
  embedModel: string;
} {
  return {
    client: new QdrantClient({ url: DEFAULT_QDRANT_URL }),
    collection: DEFAULT_COLLECTION,
    ollamaUrl: DEFAULT_OLLAMA_URL,
    embedModel: DEFAULT_EMBED_MODEL,
  };
}
