/**
 * E2E test for all three WhatsApp flows: flow-task, git-sync, /code /file.
 * Run: node --import tsx scripts/test-wa-three-flows-e2e.ts [flow|git-sync|code|all]
 * Default: all
 */
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const TEST_TARGET =
  process.env.OPENCLAW_E2E_WHATSAPP_TARGET || "+85264412381";

function loadConfigEnv(): void {
  const configPath =
    process.env.OPENCLAW_CONFIG_PATH ||
    path.join(process.env.HOME || "/tmp", ".openclaw", "openclaw.json");
  try {
    const config = JSON.parse(
      readFileSync(configPath, "utf-8"),
    ) as { env?: { vars?: Record<string, string> } };
    const vars = config.env?.vars;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        if (typeof v === "string" && v.length > 0 && !process.env[k]) {
          process.env[k] = v;
        }
      }
    }
  } catch {
    // ignore
  }
}

type FlowKind = "flow-task" | "git-sync" | "code";

function buildEvent(flow: FlowKind, messageId: string): {
  type: string;
  action: string;
  sessionKey: string;
  context: Record<string, unknown>;
  messages: unknown[];
} {
  const base = {
    type: "message",
    action: "received",
    sessionKey: `agent:main:whatsapp:direct:${TEST_TARGET}`,
    context: {
      from: TEST_TARGET,
      channelId: "whatsapp",
      messageId,
      metadata: { senderId: TEST_TARGET },
    },
    messages: [] as unknown[],
  };

  if (flow === "flow-task") {
    const content = "/flow e2e-verify-task";
    return {
      ...base,
      context: { ...base.context, content },
      messages: [{ content: { text: content } }],
    };
  }
  if (flow === "git-sync") {
    const content = "/git-sync";
    return {
      ...base,
      context: { ...base.context, content },
      messages: [{ content: { text: content } }],
    };
  }
  // /code
  const content = "/code 打印hello";
  return {
    ...base,
    context: { ...base.context, content },
    messages: [{ content: { text: content } }],
  };
}

async function runFlow(flow: FlowKind): Promise<{ ok: boolean; reason?: string }> {
  const messageId = `e2e-${flow}-${Date.now()}`;
  const event = buildEvent(flow, messageId);

  const handlerPath = path.join(
    process.env.HOME || "/tmp",
    ".openclaw",
    "flow-task-hook",
    "handler.ts",
  );

  const mod = await import(pathToFileURL(handlerPath).href);
  const handler = mod.default;

  await handler(event);

  const logPath = path.join(
    process.env.HOME || "/tmp",
    ".openclaw",
    "state",
    "flow-task-hook-delivery.jsonl",
  );
  let lastLine = "";
  try {
    const raw = await readFile(logPath, "utf-8");
    const lines = raw.trim().split("\n").filter(Boolean);
    lastLine = lines[lines.length - 1] || "";
  } catch {
    return { ok: false, reason: "could not read delivery log" };
  }

  const parsed = (() => {
    try {
      return JSON.parse(lastLine);
    } catch {
      return {};
    }
  })();

  if (parsed.messageId !== messageId) {
    return { ok: false, reason: `log messageId mismatch: ${parsed.messageId}` };
  }
  if (parsed.phase === "direct-send" && parsed.ok === true) {
    return { ok: true };
  }
  if (parsed.phase === "direct-send" && parsed.ok === false) {
    const reason = parsed.attempts?.[0]?.reason || JSON.stringify(parsed);
    return { ok: false, reason };
  }
  return { ok: false, reason: `unexpected phase: ${parsed.phase}` };
}

async function main() {
  loadConfigEnv();
  process.env.OPENCLAW_INGRESS_TOKEN =
    process.env.OPENCLAW_INGRESS_TOKEN || "local-ingress-test-token";
  process.env.OPENCLAW_REPO_DIR = process.env.OPENCLAW_REPO_DIR || ROOT;

  const arg = process.argv[2] || "all";
  const flows: FlowKind[] =
    arg === "all"
      ? ["flow-task", "git-sync", "code"]
      : arg === "flow" || arg === "flow-task"
        ? ["flow-task"]
        : arg === "git-sync"
          ? ["git-sync"]
          : arg === "code" || arg === "file"
            ? ["code"]
            : ["flow-task", "git-sync", "code"];

  console.log("E2E: testing flows:", flows.join(", "));
  console.log("  target:", TEST_TARGET);

  const results: Record<FlowKind, boolean> = {
    "flow-task": false,
    "git-sync": false,
    code: false,
  };

  for (const flow of flows) {
    process.stdout.write(`  ${flow}... `);
    try {
      const r = await runFlow(flow);
      results[flow] = r.ok;
      if (r.ok) {
        console.log("✓ OK");
      } else {
        console.log("✗ FAIL:", r.reason || "");
      }
    } catch (err) {
      results[flow] = false;
      console.log("✗ ERROR:", err instanceof Error ? err.message : String(err));
    }
  }

  const allOk = flows.every((f) => results[f]);
  if (allOk) {
    console.log("\nE2E: ✓ All flows passed.");
  } else {
    const failed = flows.filter((f) => !results[f]);
    throw new Error(`Flows failed: ${failed.join(", ")}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
