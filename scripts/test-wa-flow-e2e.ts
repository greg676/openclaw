/**
 * Full-chain E2E test: flow-task handler → n8n webhook → sendViaCli (message send).
 * Run: node --import tsx scripts/test-wa-flow-e2e.ts
 * Loads env from openclaw.json so OPENCLAW_AGENT_HOOK_WEBHOOK_URL (flow-task) is used.
 */
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const TEST_TARGET = process.env.OPENCLAW_E2E_WHATSAPP_TARGET || "+85264412381";
const MESSAGE_ID = `e2e-${Date.now()}`;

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

async function runE2E() {
  loadConfigEnv();
  process.env.OPENCLAW_INGRESS_TOKEN =
    process.env.OPENCLAW_INGRESS_TOKEN || "local-ingress-test-token";
  process.env.OPENCLAW_REPO_DIR = process.env.OPENCLAW_REPO_DIR || ROOT;

  const handlerPath = path.join(
    process.env.HOME || "/tmp",
    ".openclaw",
    "flow-task-hook",
    "handler.ts",
  );

  const event = {
    type: "message",
    action: "received",
    sessionKey: `agent:main:whatsapp:direct:${TEST_TARGET}`,
    context: {
      from: TEST_TARGET,
      content: "/flow e2e-test",
      messageId: MESSAGE_ID,
      channelId: "whatsapp",
      metadata: { senderId: TEST_TARGET },
    },
    messages: [{ content: { text: "/flow e2e-test" } }],
  };

  console.log("E2E: invoking flow-task handler...");
  console.log("  target:", TEST_TARGET);
  console.log("  messageId:", MESSAGE_ID);

  const mod = await import(pathToFileURL(handlerPath).href);
  const handler = mod.default;

  await handler(event);

  console.log("E2E: handler completed. Checking delivery log...");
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
    console.warn("E2E: could not read delivery log");
  }

  const parsed = (() => {
    try {
      return JSON.parse(lastLine);
    } catch {
      return {};
    }
  })();

  if (parsed.phase === "direct-send" && parsed.ok === true) {
    console.log("E2E: ✓ Full chain passed. Reply delivered.");
  } else if (parsed.phase === "direct-send" && parsed.ok === false) {
    const reason = parsed.attempts?.[0]?.reason || JSON.stringify(parsed);
    throw new Error(`direct-send failed: ${reason}`);
  } else {
    console.log("E2E: handler ran. Last log entry:", parsed.phase || "(none)");
  }
}

runE2E().catch((err) => {
  console.error(err);
  process.exit(1);
});
