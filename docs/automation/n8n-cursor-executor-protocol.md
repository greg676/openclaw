---
summary: "Task contract for n8n and Cursor CLI workers"
read_when:
  - You are implementing Cursor worker integration
  - You need stable task and result JSON schemas
title: "n8n Cursor Executor Protocol"
---

# n8n Cursor Executor Protocol

Use this contract between orchestration workflows and the coding executor.

## Task payload (n8n -> executor)

```json
{
  "taskId": "3e4d17f7-6d8c-43ef-b3b3-7d8f8dbe1e9f",
  "traceId": "6db6f70e-a91f-4e1e-9c66-106fd6d2c2b6",
  "idempotencyKey": "4b4cb97036b1...",
  "source": "whatsapp",
  "senderId": "+15551234567",
  "chatId": "1203630...@g.us",
  "repo": "/Users/runner/work/repo",
  "branch": "main",
  "intent": "修复测试失败并说明原因",
  "execMode": "local",
  "timeoutSec": 600
}
```

Required keys:

- `taskId`
- `traceId`
- `idempotencyKey`
- `intent`

Recommended keys:

- `repo`, `branch` for deterministic workspace targeting
- `source`, `senderId`, `chatId` for callback routing and audit
- `timeoutSec` for hard executor timeout

## Result payload (executor -> n8n)

The executor must print one JSON object as the final line of stdout:

```json
{
  "ok": true,
  "summary": "已完成修复，并添加验证步骤。",
  "artifactUrl": "https://storage.example.com/jobs/3e4d17f7.log",
  "exitCode": 0,
  "error": null
}
```

Rules:

- `ok` is authoritative.
- `summary` is always required and user-facing.
- `artifactUrl` is optional but recommended for logs/diffs.
- `exitCode` must be numeric.
- `error` must be `null` on success, a short machine-readable string on failure.

## Normalized callback payload (n8n -> callback endpoint)

```json
{
  "taskId": "3e4d17f7-6d8c-43ef-b3b3-7d8f8dbe1e9f",
  "traceId": "6db6f70e-a91f-4e1e-9c66-106fd6d2c2b6",
  "idempotencyKey": "4b4cb97036b1...",
  "status": "succeeded",
  "summary": "已完成修复，并添加验证步骤。",
  "artifactUrl": "https://storage.example.com/jobs/3e4d17f7.log",
  "exitCode": 0,
  "error": null,
  "source": "whatsapp",
  "senderId": "+15551234567",
  "chatId": "1203630...@g.us",
  "intent": "修复测试失败并说明原因",
  "finishedAt": "2026-03-10T12:34:56.000Z"
}
```

## Error semantics

- `invalid_payload`: missing required keys in task payload
- `policy_denied`: blocked by allowlist or policy gate
- `workspace_error`: repository path/branch not available
- `execution_timeout`: executor exceeded `timeoutSec`
- `executor_failed`: CLI returned non-zero with known failure
- `invalid_executor_output`: stdout did not contain parseable result JSON

## Security baseline

- Never pass raw user intent into unrestricted shell templates.
- Keep execution command as a fixed wrapper with validated flags.
- Block high-risk operations unless an approval step marked task as trusted.
- Strip secrets/tokens from `summary` and artifact content.

## Backward compatibility

When adding fields:

- Additive keys only.
- Existing keys keep type stability.
- Preserve `ok`, `summary`, `exitCode`, and `error` semantics.
