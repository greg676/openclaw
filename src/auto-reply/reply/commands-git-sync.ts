import { runGitSync } from "../../infra/git-sync.js";
import { rejectUnauthorizedCommand } from "./command-gates.js";
import type { CommandHandler } from "./commands-types.js";

export const handleGitSyncCommand: CommandHandler = async (params, allowTextCommands) => {
  if (!allowTextCommands) {
    return null;
  }
  const normalized = params.command.commandBodyNormalized.trim().replaceAll("／", "/");
  if (!/(?:^|\s)\/git-sync\b/i.test(normalized)) {
    return null;
  }
  const unauthorized = rejectUnauthorizedCommand(params, "/git-sync");
  if (unauthorized) {
    return unauthorized;
  }
  const baseDir =
    process.env.OPENCLAW_GIT_SYNC_BASE ??
    process.env.OPENCLAW_FLOW_REPO_DIR ??
    params.cfg.skills?.entries?.["git-sync"]?.config?.baseDir;
  if (!baseDir || typeof baseDir !== "string") {
    return {
      shouldContinue: false,
      reply: {
        text: "⏭️ 已跳过：请配置 OPENCLAW_GIT_SYNC_BASE 或 OPENCLAW_FLOW_REPO_DIR",
      },
    };
  }
  const result = await runGitSync({ baseDir, timeoutMs: 120_000 });
  return {
    shouldContinue: false,
    reply: { text: result.message },
  };
};
