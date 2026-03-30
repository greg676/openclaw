import { Type } from "@sinclair/typebox";
import type { OpenClawConfig } from "../../config/config.js";
import { runGitSync } from "../../infra/git-sync.js";
import type { AnyAgentTool } from "./common.js";

const GitSyncToolSchema = Type.Object({
  command: Type.Optional(Type.String()),
  commandName: Type.Optional(Type.String()),
  skillName: Type.Optional(Type.String()),
});

export function createGitSyncTool(opts?: { config?: OpenClawConfig }): AnyAgentTool {
  return {
    label: "Git Sync",
    name: "git_sync",
    description:
      "Run git pull --ff-only on SleekFlow repos under a base directory. Used by /git-sync skill command.",
    parameters: GitSyncToolSchema,
    execute: async (_toolCallId) => {
      const baseDir =
        process.env.OPENCLAW_GIT_SYNC_BASE ??
        process.env.OPENCLAW_FLOW_REPO_DIR ??
        opts?.config?.skills?.entries?.["git-sync"]?.config?.baseDir;
      if (!baseDir || typeof baseDir !== "string") {
        return {
          content: [
            {
              type: "text",
              text: "⏭️ 已跳过：请配置 OPENCLAW_GIT_SYNC_BASE 或 OPENCLAW_FLOW_REPO_DIR（在 openclaw.json env.vars 或 skills.entries[\"git-sync\"].config.baseDir）",
            },
          ],
          details: { ok: false, message: "未配置 baseDir" },
        };
      }
      const result = await runGitSync({ baseDir, timeoutMs: 120_000 });
      const text = result.message;
      return {
        content: [{ type: "text", text }],
        details: {
          ok: result.ok,
          message: result.message,
          matched: result.matched,
          success: result.success,
          dirty: result.dirty,
          failed: result.failed,
          refconflict: result.refconflict,
        },
      };
    },
  };
}
