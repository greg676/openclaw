#!/usr/bin/env node
/**
 * Smoke-test OpenClaw /hooks/agent from the same network context as n8n (e.g. Docker exec).
 *
 * Usage:
 *   OPENCLAW_HOOKS_TOKEN=secret OPENCLAW_HOOKS_URL=http://127.0.0.1:18789/hooks/agent node scripts/n8n/verify-openclaw-hook.mjs
 *
 * Optional:
 *   OPENCLAW_HOOK_AGENT_ID=main
 */
const url = process.env.OPENCLAW_HOOKS_URL || "http://127.0.0.1:18789/hooks/agent";
const token = process.env.OPENCLAW_HOOKS_TOKEN;
const agentId = process.env.OPENCLAW_HOOK_AGENT_ID || "main";

if (!token) {
  console.error("OPENCLAW_HOOKS_TOKEN is required");
  process.exit(1);
}

const body = {
  message: "n8n verify-openclaw-hook smoke test",
  name: "HookVerify",
  agentId,
  deliver: false,
  wakeMode: "now",
};

const res = await fetch(url, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify(body),
});

const text = await res.text();
console.log(res.status, text);
if (!res.ok) {
  process.exit(2);
}
let parsed;
try {
  parsed = JSON.parse(text);
} catch {
  process.exit(0);
}
if (parsed.runId) {
  console.log("Note: HTTP runId is for logging only; it is not a reliable completion handle.");
}
