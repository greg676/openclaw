#!/usr/bin/env node

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { argv, exit } from "node:process";

const parseArgs = (raw) => {
  const result = {};
  for (let i = 2; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item.startsWith("--")) {
      continue;
    }
    const key = item.slice(2);
    const next = raw[i + 1];
    const hasNextValue = i + 1 < raw.length && typeof next === "string" && !next.startsWith("--");
    const value = hasNextValue ? next : "true";
    result[key] = value;
    if (hasNextValue) {
      i += 1;
    }
  }
  return result;
};

const args = parseArgs(argv);
const taskId = args["task-id"] || "unknown-task";
const traceId = args["trace-id"] || "unknown-trace";
const idempotencyKey = args["idempotency-key"] || "unknown-idempotency";
const intent = args.intent || "";
const repo = args.repo || "";
const branch = args.branch || "";
const senderId = args["sender-id"] || "";
const chatId = args["chat-id"] || "";
const source = args.source || "whatsapp";
const timeoutSec = Math.max(Number(args["timeout-sec"] || 600), 30);

if (!intent.trim()) {
  console.log(
    JSON.stringify({
      ok: false,
      taskId,
      traceId,
      idempotencyKey,
      source,
      senderId,
      chatId,
      summary: "Missing intent.",
      artifactUrl: null,
      exitCode: 2,
      error: "invalid_payload",
    }),
  );
  exit(0);
}

const promptLines = [
  "You are running from n8n automation.",
  `Task traceId: ${traceId}`,
  `Repository: ${repo || "(not provided)"}`,
  `Branch: ${branch || "(not provided)"}`,
  "User intent:",
  intent,
  "Respond with concise implementation summary in plain text.",
];

const resolveCursorBin = () => {
  const candidates = [
    process.env.CURSOR_BIN,
    "/usr/local/bin/cursor",
    "/opt/homebrew/bin/cursor",
    "cursor",
  ].filter(Boolean);
  return candidates.find((bin) => bin === "cursor" || existsSync(bin)) || "cursor";
};

const cursorArgs = [
  "agent",
  "-p",
  promptLines.join("\n"),
  "--output-format",
  "text",
  "--trust",
  "--force",
];
if (repo) {
  cursorArgs.push("--workspace", repo);
}

const child = spawn(resolveCursorBin(), cursorArgs, {
  cwd: repo || process.cwd(),
  env: process.env,
  stdio: ["ignore", "pipe", "pipe"],
});

let stdout = "";
let stderr = "";
let killedByTimeout = false;
let finalized = false;
const timer = setTimeout(() => {
  killedByTimeout = true;
  child.kill("SIGKILL");
}, timeoutSec * 1000);

child.stdout.on("data", (chunk) => {
  stdout += chunk.toString();
});
child.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

child.on("error", (error) => {
  if (finalized) {
    return;
  }
  finalized = true;
  clearTimeout(timer);
  console.log(
    JSON.stringify({
      ok: false,
      taskId,
      traceId,
      idempotencyKey,
      source,
      senderId,
      chatId,
      summary: `Failed to start cursor process: ${error.code || "spawn_error"}`,
      artifactUrl: null,
      exitCode: 127,
      error: "executor_spawn_failed",
    }),
  );
  exit(0);
});

child.on("close", (code) => {
  if (finalized) {
    return;
  }
  finalized = true;
  clearTimeout(timer);
  const trimmed = stdout.trim();
  const summary = trimmed
    ? trimmed.slice(0, 1500)
    : stderr.trim().slice(0, 800) || "Cursor produced no output.";

  if (killedByTimeout) {
    console.log(
      JSON.stringify({
        ok: false,
        taskId,
        traceId,
        idempotencyKey,
        source,
        senderId,
        chatId,
        summary: `Cursor execution timed out after ${timeoutSec}s.`,
        artifactUrl: null,
        exitCode: 124,
        error: "execution_timeout",
      }),
    );
    return;
  }

  if (code !== 0) {
    console.log(
      JSON.stringify({
        ok: false,
        taskId,
        traceId,
        idempotencyKey,
        source,
        senderId,
        chatId,
        summary,
        artifactUrl: null,
        exitCode: Number(code ?? 1),
        error: "executor_failed",
      }),
    );
    return;
  }

  console.log(
    JSON.stringify({
      ok: true,
      taskId,
      traceId,
      idempotencyKey,
      source,
      senderId,
      chatId,
      summary,
      artifactUrl: null,
      exitCode: 0,
      error: null,
    }),
  );
});
