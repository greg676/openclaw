import fs from "node:fs";
import path from "node:path";
import { canonicalRepoName, canonicalSourceId } from "./canonical.js";
import { MAX_FILE_BYTES } from "./config.js";

export type ScannedFile = {
  absolutePath: string;
  repo: string;
  source: string;
  priority: "high" | "normal";
};

const EXCLUDE_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "bin",
  "obj",
  ".next",
  ".nuxt",
  "coverage",
  "__pycache__",
  ".vs",
  ".idea",
  ".angular",
  "TestResults",
]);

const WWWROOT_LIB = path.join("wwwroot", "lib");

const LOCK_FILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "npm-shrinkwrap.json",
]);

const TEXT_EXT = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".cs",
  ".py",
  ".md",
  ".yaml",
  ".yml",
  ".sql",
  ".html",
  ".css",
  ".scss",
  ".swift",
  ".kt",
  ".gradle",
  ".xml",
  ".sh",
  ".proto",
  ".csproj",
  ".sln",
]);

function isHighPriorityPath(relLower: string, baseName: string): boolean {
  const b = baseName.toLowerCase();
  if (/^readme/i.test(b)) {
    return true;
  }
  if (b.includes("contributing")) {
    return true;
  }
  if (relLower.split(/[/\\]/).includes("docs")) {
    return true;
  }
  if (relLower.includes("architecture")) {
    return true;
  }
  if (relLower.includes("/adr/") || relLower.startsWith("adr/")) {
    return true;
  }
  if (b.includes("adr") && b.endsWith(".md")) {
    return true;
  }
  return false;
}

function shouldIncludeFile(absPath: string): boolean {
  const base = path.basename(absPath);
  const baseLower = base.toLowerCase();
  if (LOCK_FILES.has(baseLower)) {
    return false;
  }
  if (baseLower.endsWith(".min.js") || baseLower.endsWith(".min.css")) {
    return false;
  }
  if (baseLower.endsWith(".map")) {
    return false;
  }
  if (baseLower.endsWith(".d.ts")) {
    return false;
  }
  if (baseLower.endsWith(".designer.cs")) {
    return false;
  }
  if (baseLower.endsWith("modelsnapshot.cs")) {
    return false;
  }
  if (base === "Dockerfile") {
    return true;
  }
  if (
    baseLower.startsWith("docker-compose") &&
    (baseLower.endsWith(".yml") || baseLower.endsWith(".yaml"))
  ) {
    return true;
  }
  const ext = path.extname(base).toLowerCase();
  if (ext === ".json") {
    if (baseLower === "package.json") {
      return true;
    }
    if (baseLower.startsWith("tsconfig") && baseLower.endsWith(".json")) {
      return true;
    }
    if (baseLower.startsWith("appsettings") && baseLower.endsWith(".json")) {
      return true;
    }
    return false;
  }
  return TEXT_EXT.has(ext);
}

function walkRepo(repoName: string, repoRoot: string, out: ScannedFile[]): void {
  const stack: string[] = [repoRoot];
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir) {
      break;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      const relFromRepo = path.relative(repoRoot, full);
      if (e.isDirectory()) {
        if (EXCLUDE_DIRS.has(e.name)) {
          continue;
        }
        const relSlash = relFromRepo.split(path.sep).join("/");
        if (relSlash.includes(WWWROOT_LIB)) {
          continue;
        }
        stack.push(full);
        continue;
      }
      if (!e.isFile()) {
        continue;
      }
      let st: fs.Stats;
      try {
        st = fs.statSync(full);
      } catch {
        continue;
      }
      if (st.size > MAX_FILE_BYTES) {
        continue;
      }
      if (!shouldIncludeFile(full)) {
        continue;
      }
      const base = path.basename(full);
      const relLower = relFromRepo.replace(/\\/g, "/").toLowerCase();
      const priority = isHighPriorityPath(relLower, base) ? "high" : "normal";
      out.push({
        absolutePath: full,
        repo: canonicalRepoName(repoName),
        source: canonicalSourceId(repoName, relFromRepo.split(path.sep).join("/")),
        priority,
      });
    }
  }
}

export function scanWorkspace(baseDir: string): ScannedFile[] {
  const out: ScannedFile[] = [];
  let names: string[];
  try {
    names = fs.readdirSync(baseDir);
  } catch (err) {
    throw new Error(`Cannot read base directory ${baseDir}: ${err}`, { cause: err });
  }
  for (const name of names) {
    const repoRoot = path.join(baseDir, name);
    let st: fs.Stats;
    try {
      st = fs.statSync(repoRoot);
    } catch {
      continue;
    }
    if (!st.isDirectory()) {
      continue;
    }
    walkRepo(name, repoRoot, out);
  }
  out.sort((a, b) => a.source.localeCompare(b.source));
  return out;
}
