/**
 * Single place for Unicode-safe strings used as stable IDs in cache and Qdrant.
 */

function replaceLoneSurrogates(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = input.charCodeAt(i + 1);
      if (i + 1 < input.length && next >= 0xdc00 && next <= 0xdfff) {
        out += input[i] + input[i + 1];
        i++;
      } else {
        out += "\uFFFD";
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      out += "\uFFFD";
      continue;
    }
    out += input[i];
  }
  return out;
}

export function makeWellFormed(input: string): string {
  const maybeWellFormed = input as string & { toWellFormed?: () => string };
  if (typeof maybeWellFormed.toWellFormed === "function") {
    return maybeWellFormed.toWellFormed();
  }
  return replaceLoneSurrogates(input);
}

/** Top-level workspace folder name (repo id), for payloads. */
export function canonicalRepoName(repoFolderName: string): string {
  return makeWellFormed(repoFolderName);
}

/**
 * Stable document id: `repo/relative/path` with forward slashes, Unicode-safe for JSON/Qdrant.
 */
export function canonicalSourceId(repoFolderName: string, relativePathPosix: string): string {
  const raw = `${repoFolderName}/${relativePathPosix}`;
  return makeWellFormed(raw);
}
