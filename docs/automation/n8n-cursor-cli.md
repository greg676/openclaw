---
summary: "Build a WhatsApp to n8n to Cursor CLI automation lane"
read_when:
  - You want n8n to orchestrate coding tasks from WhatsApp triggers
  - You need idempotent task execution with status callbacks
title: "n8n + Cursor CLI"
---

# n8n + Cursor CLI

This guide builds a workflow-only automation lane:

- Trigger from OpenClaw webhook events
- Orchestrate in n8n
- Execute coding tasks through a local or remote Cursor CLI worker
- Send status and final summary back to chat

This page does not require changing OpenClaw source code.

Trust boundary:

- WhatsApp users send plain messages only (no technical auth headers).
- Authentication is enforced between systems (OpenClaw -> n8n and n8n -> OpenClaw callback).

## Architecture

```mermaid
flowchart LR
  waUser[WhatsAppUser] --> ocHooks[OpenClawHooks]
  ocHooks --> waIngress[WorkflowA_wa_ingress]
  waIngress --> cursorExec[WorkflowB_cursor_execute]
  cursorExec --> callback[OpenClawResultCallback]
  callback --> waUser
```

## Prerequisites

- OpenClaw gateway with webhook hooks enabled (see [/automation/webhook](/automation/webhook)).
- n8n instance with:
  - `Webhook`, `Code`, `IF`, `HTTP Request`, `Execute Workflow`, `Execute Command`
  - Optional Postgres credentials for durable idempotency
- A runnable local command for your coding worker (for example a Cursor/agent CLI wrapper script).

## Environment variables

Set these in n8n before importing workflows:

- `OPENCLAW_HOOKS_TOKEN`
- `OPENCLAW_INGRESS_TOKEN` (recommended; used to protect OpenClaw -> n8n ingress webhook)
- `OPENCLAW_HOOKS_AGENT_URL` (for example `http://127.0.0.1:18789/hooks/agent`)
- `OPENCLAW_RESULT_CALLBACK_URL` (endpoint for completion callbacks)
- `OPENCLAW_RESULT_CALLBACK_TOKEN`
- `CURSOR_EXEC_WRAPPER_PATH` (for example `/opt/openclaw/scripts/n8n/cursor-exec-wrapper.mjs`)
- `CURSOR_API_KEY` (for `cursor agent` authentication)
- `CURSOR_BIN` (optional override for the cursor executable path)

## Import the workflow templates

Import both templates from:

- `docs/automation/examples/n8n-wa-ingress.workflow.json`
- `docs/automation/examples/n8n-cursor-execute.workflow.json`

Then update credentials and environment references.
For Postgres-backed digest orchestration and OpenClaw `POST /hooks/agent` handoffs, see [/automation/n8n-supervisor-canonical-store](/automation/n8n-supervisor-canonical-store).

### One-command import via n8n API

If you have n8n API access, you can auto-create and link both workflows:

```bash
N8N_BASE_URL="https://your-n8n.example.com" \
N8N_API_KEY="n8n_api_key_here" \
node scripts/n8n/import-workflows.mjs --activate
```

This script:

- creates `cursor_execute`
- creates `wa_ingress`
- updates `wa_ingress` to reference the created `cursor_execute` workflow id
- when `OPENCLAW_INGRESS_TOKEN` (or `OPENCLAW_HOOKS_TOKEN`) is set, creates/reuses an `httpHeaderAuth` credential and binds it to `Webhook Ingress` (`authentication=headerAuth`)
- optionally activates both workflows with `--activate`

## Ingress payload contract

`wa_ingress` expects:

```json
{
  "messageId": "wamid.HBgN...",
  "senderId": "+15551234567",
  "chatId": "1203630...@g.us",
  "text": "请帮我修复 test 失败",
  "timestamp": 1762501322,
  "source": "whatsapp",
  "execMode": "local",
  "repo": "/Users/runner/work/repo",
  "branch": "main"
}
```

If `OPENCLAW_INGRESS_TOKEN` (or `OPENCLAW_HOOKS_TOKEN`) is set, include:

- Header: `Authorization: Bearer <token>` on the OpenClaw -> n8n request (not user-side WhatsApp messages)

Required fields:

- `messageId`
- `senderId`
- `text`

Optional fields:

- `chatId`, `timestamp`, `source`, `execMode`, `repo`, `branch`

`traceId` and `idempotencyKey` are generated in workflow code nodes.

### Command routing

`wa_ingress` routes only command-like intents to Cursor execution:

- `/code ...`
- `/file ...`
- `/git-sync`
- `/flow ...`

`wa_ingress` responds immediately with `202` (`{"accepted":true,"message":"Task received"}`), then continues async processing.

- Matching commands continue to `cursor_execute`.
- Non-command messages are filtered out before execution (no `cursor_execute` run).

### User command usage

WhatsApp users do not need to set headers or any technical auth values. They only send plain text:

- `hello` -> stays in normal chat flow (no coding execution).
- `/code <task>` -> enters coding pipeline (`wa_ingress -> cursor_execute -> callback`).
- `/file <task>` -> enters coding pipeline (`wa_ingress -> cursor_execute -> callback`).
- `/git-sync` -> enters coding pipeline (`wa_ingress -> cursor_execute -> callback`).
- `/flow <task>` -> enters coding pipeline (`wa_ingress -> cursor_execute -> callback`).

## Idempotency and tracing rules

- `traceId`: generated once at ingress and forwarded end-to-end.
- `idempotencyKey`: deterministic text key from `messageId + senderId + normalizedText`.
- Store `idempotencyKey` in a durable store (recommended: Postgres unique index).
- On duplicate hit:
  - Return `accepted=true`, `duplicate=true`
  - Skip execution
  - Send a short "already processing" acknowledgment

## Execution modes

- `local`:
  - `Execute Command` runs the wrapper script from `CURSOR_EXEC_WRAPPER_PATH` on the same host as n8n.
  - Best for MVP and lowest setup overhead.
- `remote`:
  - n8n posts the normalized task payload to a remote worker endpoint.
  - Keeps orchestration unchanged while moving execution off-host.

Use `execMode` in payload or `DEFAULT_EXEC_MODE` as fallback.

## Callback payload from executor workflow

`cursor_execute` sends a callback payload like:

```json
{
  "taskId": "3e4d17f7-6d8c-43ef-b3b3-7d8f8dbe1e9f",
  "traceId": "6db6f70e-a91f-4e1e-9c66-106fd6d2c2b6",
  "idempotencyKey": "4b4cb97036b1...",
  "status": "succeeded",
  "summary": "完成修复并生成变更摘要。",
  "artifactUrl": "https://storage.example.com/jobs/3e4d17f7.log",
  "exitCode": 0,
  "error": null
}
```

## Operational guardrails

- Keep command execution on a strict allowlist template.
- Set hard timeouts and bounded retries.
- Include `traceId` in every acknowledgment and error path.
- Add sender-based rate limits before enqueue/execute.
- Route high-risk intents (`delete`, `reset`, `publish`) to approval branches.

## Related docs

- [/automation/webhook](/automation/webhook)
- [/automation/hooks](/automation/hooks)
