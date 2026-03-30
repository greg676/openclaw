import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export type RagIngestCache = {
  version: 1;
  files: Record<string, string>;
};

export async function loadCache(cachePath: string): Promise<RagIngestCache> {
  try {
    const raw = await fs.readFile(cachePath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed.version !== 1 || typeof parsed.files !== "object" || parsed.files === null) {
      return { version: 1, files: {} };
    }
    return { version: 1, files: parsed.files };
  } catch {
    return { version: 1, files: {} };
  }
}

export async function saveCache(cachePath: string, data: RagIngestCache): Promise<void> {
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

export async function sha256File(absolutePath: string): Promise<string> {
  const buf = await fs.readFile(absolutePath);
  return createHash("sha256").update(buf).digest("hex");
}

export function diffAgainstCache(
  current: Map<string, string>,
  cache: RagIngestCache,
): {
  removed: string[];
  newOrChanged: string[];
  unchanged: string[];
} {
  const prev = cache.files;
  const removed = [];
  for (const k of Object.keys(prev)) {
    if (!current.has(k)) {
      removed.push(k);
    }
  }
  const newOrChanged = [];
  const unchanged = [];
  for (const [k, h] of current) {
    if (prev[k] === h) {
      unchanged.push(k);
    } else {
      newOrChanged.push(k);
    }
  }
  return { removed, newOrChanged, unchanged };
}

/**
 * Diff only keys present in `current` (subset ingest). Does not compute `removed`;
 * use when `--max-files` limits the scan so cache keys outside the subset are ignored.
 */
export function diffInScope(
  current: Map<string, string>,
  cache: RagIngestCache,
): {
  newOrChanged: string[];
  unchanged: string[];
} {
  const prev = cache.files;
  const newOrChanged = [];
  const unchanged = [];
  for (const [k, h] of current) {
    if (prev[k] === h) {
      unchanged.push(k);
    } else {
      newOrChanged.push(k);
    }
  }
  return { newOrChanged, unchanged };
}
