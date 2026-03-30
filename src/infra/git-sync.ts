/**
 * Native git sync: run git pull --ff-only on SleekFlow repos under a base directory.
 * Used by /git-sync command when OPENCLAW_GIT_SYNC_NATIVE is enabled (default).
 */

import fs from "node:fs";
import path from "node:path";
import { runCommandWithTimeout } from "../process/exec.js";

const SLEEKFLOW_URL_RE = /github\.com[:/]SleekFlow\//i;

export type GitSyncResult = {
  ok: boolean;
  message: string;
  matched: number;
  success: number;
  dirty: number;
  failed: number;
  refconflict: number;
};

export async function runGitSync(params: {
  baseDir: string;
  timeoutMs?: number;
}): Promise<GitSyncResult> {
  const { baseDir, timeoutMs = 120_000 } = params;
  const resolved = path.resolve(baseDir);

  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    return {
      ok: false,
      message: `⏭️ 已跳过：目录不存在 ${resolved}`,
      matched: 0,
      success: 0,
      dirty: 0,
      failed: 0,
      refconflict: 0,
    };
  }

  const entries = fs.readdirSync(resolved, { withFileTypes: true });
  const repos: string[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const repoPath = path.join(resolved, e.name);
    if (fs.existsSync(path.join(repoPath, ".git"))) {
      repos.push(repoPath);
    }
  }

  if (repos.length === 0) {
    return {
      ok: true,
      message: "⏭️ 已跳过：未发现可同步的 Git 仓库",
      matched: 0,
      success: 0,
      dirty: 0,
      failed: 0,
      refconflict: 0,
    };
  }

  let matched = 0;
  let success = 0;
  let dirty = 0;
  let failed = 0;
  let refconflict = 0;

  for (const repo of repos) {
    const urlRes = await runCommandWithTimeout(
      ["git", "-C", repo, "remote", "get-url", "origin"],
      { timeoutMs: 5000 },
    );
    const url = (urlRes.stdout ?? "").trim();
    if (!SLEEKFLOW_URL_RE.test(url)) {
      continue;
    }
    matched += 1;

    const statusRes = await runCommandWithTimeout(
      ["git", "-C", repo, "status", "--porcelain"],
      { timeoutMs: 5000 },
    );
    if ((statusRes.stdout ?? "").trim()) {
      dirty += 1;
      continue;
    }

    const pullRes = await runCommandWithTimeout(
      ["git", "-C", repo, "pull", "--ff-only"],
      { timeoutMs: 60_000, cwd: repo },
    );

    if (pullRes.code === 0) {
      success += 1;
    } else if (
      (pullRes.stderr ?? "").includes("refusing to merge") ||
      (pullRes.stderr ?? "").includes("Cannot fast-forward")
    ) {
      refconflict += 1;
    } else {
      failed += 1;
    }
  }

  if (matched === 0) {
    return {
      ok: true,
      message: "⏭️ 已跳过：未发现可同步的 SleekFlow 仓库",
      matched: 0,
      success: 0,
      dirty: 0,
      failed: 0,
      refconflict: 0,
    };
  }

  const parts: string[] = [];
  if (success > 0) parts.push(`✅ ${success} 个已同步`);
  if (dirty > 0) parts.push(`⏭️ ${dirty} 个有未提交更改`);
  if (failed > 0) parts.push(`❌ ${failed} 个失败`);
  if (refconflict > 0) parts.push(`⚠️ ${refconflict} 个需 rebase`);

  const message = parts.length > 0 ? parts.join("；") : "✅ 无更新";
  return {
    ok: failed === 0,
    message,
    matched,
    success,
    dirty,
    failed,
    refconflict,
  };
}
