---
summary: "n8n supervisor with Postgres canonical store, digest scheduler, and OpenClaw agent hooks"
read_when:
  - You run n8n in Docker next to OpenClaw and want durable digest + handoff state
  - You need importable workflows for Telegram ingress, digest sweep, and human/agent handoff
title: "n8n Supervisor (Canonical Store)"
---

# n8n supervisor (canonical store)

This lane complements [/automation/webhook](/automation/webhook): n8n owns **workflow state** in Postgres (`source_messages`, `digests`, `handoffs`) while OpenClaw remains the **agent runtime** via `POST /hooks/agent` (async acceptance only; see webhook docs).

## Prerequisites

- Postgres reachable from n8n (often the same database n8n already uses).
- OpenClaw gateway with `hooks.enabled`, `hooks.token`, and `hooks.path` (default `/hooks`).
- For agent handoff workflows: HTTP access from n8n to the gateway URL.
- Agents referenced in workflow payloads exist in `agents.list` with matching `agentId` values (for example `pm`, `arch`, `dev`, `qa`).

## Apply the schema

Run the DDL in your Postgres (once per environment): `docs/automation/examples/canonical-store.ddl.sql`

## Import workflows

Templates live in `docs/automation/examples/` (replace credential IDs after import):

- `n8n-tg-canonical-ingress.workflow.json` — Webhook ingress: normalize + idempotent `source_messages` insert
- `n8n-canonical-digest-scheduler.workflow.json` — 1-minute sweep: window gate + stub `BuildDigest` + `digests` insert + `chain_id` backfill
- `n8n-canonical-human-handoff.workflow.json` — `digests.status = ready` to Telegram DM via Bot API
- `n8n-canonical-agent-handoff.workflow.json` — Optional: `POST /hooks/agent` with `deliver: false` (Gateway accepted, not completion)

Ingress payload shape for your forwarder: `docs/automation/examples/openclaw-n8n-canonical-ingress.example.json`

## Docker networking

When n8n runs in Docker and OpenClaw on the host, use a gateway base URL such as `http://host.docker.internal:18789` (macOS/Windows Docker Desktop). On Linux, use `host-gateway` or publish the gateway on a Docker-accessible interface.

Set `OPENCLAW_HOOKS_AGENT_URL` on the n8n host to the full agent URL, for example `http://host.docker.internal:18789/hooks/agent`.

## n8n environment variables

**Human handoff**

- `TELEGRAM_BOT_TOKEN`
- `HANDOFF_TG_CHAT_ID_DEFAULT`
- Per-role overrides such as `HANDOFF_TG_CHAT_ID_PM`, `HANDOFF_TG_CHAT_ID_DEV`, etc.
- Optional `HANDOFF_SENDER_ACCOUNT_LABEL` (stored in `targetId` for audit)

**Agent handoff**

- `OPENCLAW_HOOKS_AGENT_URL` (optional; default in template uses `host.docker.internal`)

## OpenClaw HTTP credentials in n8n

Configure an **HTTP Header Auth** credential for `DispatchAgentHook`:

- Header name: `Authorization`
- Value: `Bearer <hooks.token>` (same secret as `hooks.token` in OpenClaw config)

## Operational notes

- Only one active digest **scheduler** workflow is recommended for MVP (1-minute sweep).
- Replace the `BuildDigest` code stub with an LLM node that emits the fixed JSON contract (`summary`, `decisions`, `openQuestions`, `nextRole`, `refs`).
- Do not treat HTTP `runId` from `/hooks/agent` as a completion handle; poll or correlate only via your own data plane if needed.

## Related

- [Webhooks](/automation/webhook)
- [n8n + Cursor CLI](/automation/n8n-cursor-cli)

## Verify hooks from n8n network

Use `scripts/n8n/verify-openclaw-hook.mjs` from the host or inside a container to confirm `POST /hooks/agent` accepts Bearer auth.
