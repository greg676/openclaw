---
summary: "Production checklist for n8n to Cursor CLI automation"
read_when:
  - Preparing to deploy WhatsApp to n8n to Cursor automation
  - Validating reliability and rollback readiness
title: "n8n Cursor Go Live Checklist"
---

# n8n Cursor Go Live Checklist

Use this checklist before enabling production traffic.

## Security

- [ ] Webhook endpoints protected with bearer token and private network exposure.
- [ ] `OPENCLAW_HOOKS_TOKEN` and callback tokens stored in n8n credentials or env vars.
- [ ] Execution command uses allowlisted wrapper, not raw user-provided shell text.
- [ ] High-risk intents (`delete`, `reset`, `publish`) route to manual approval path.
- [ ] Logs scrub secrets and credential-like strings.

## Reliability

- [ ] `idempotencyKey` generation deterministic and tested with duplicate payload replay.
- [ ] Durable idempotency store available (recommended Postgres unique key).
- [ ] Execution timeout enforced (`CURSOR_EXEC_TIMEOUT_SEC`) and failure mapped to `execution_timeout`.
- [ ] Retry policy configured with bounded retries and backoff.
- [ ] Failure callback path tested for local and remote execution modes.

## Observability

- [ ] `traceId` present in ingress, execution logs, and callback payload.
- [ ] Task status transitions visible in database or workflow logs.
- [ ] Alerting configured for repeated failures and queue backlog.
- [ ] Artifact retention policy defined (log lifetime and access scope).

## Deployment checks

- [ ] Imported both workflow templates:
  - `docs/automation/examples/n8n-wa-ingress.workflow.json`
  - `docs/automation/examples/n8n-cursor-execute.workflow.json`
- [ ] Updated credential IDs and workflow IDs after import.
- [ ] Verified required environment variables in n8n.
- [ ] Set `DEFAULT_EXEC_MODE` and tested both `local` and `remote`.

## Functional verification

- [ ] Valid trigger receives 202 ack with `traceId`.
- [ ] Duplicate trigger returns duplicate acknowledgment and does not execute twice.
- [ ] Local execution success path returns summary callback.
- [ ] Simulated executor failure returns failure callback with stable error code.
- [ ] Callback receiver sends readable completion message to chat.

## Rollback plan

- [ ] One-click disable switch for ingress workflow is documented.
- [ ] Executor workflow can be paused independently.
- [ ] Previous stable workflow export stored and versioned.
- [ ] Incident response runbook includes token rotation and queue drain procedure.
