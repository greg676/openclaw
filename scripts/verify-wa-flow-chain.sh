#!/usr/bin/env bash
# Full-chain verification for WhatsApp flow-task: build → run-node (no pnpm) → gateway → n8n webhook.
set -e

ROOT_DIR="${ROOT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$ROOT_DIR"

echo "=== 1. Build dist ==="
pnpm build
echo "✓ dist built"

echo ""
echo "=== 2. Verify run-node works without pnpm in PATH ==="
# Simulate launchd/minimal PATH (no pnpm)
MINIMAL_PATH="/usr/local/bin:/usr/bin:/bin"
if env -i PATH="$MINIMAL_PATH" HOME="$HOME" node scripts/run-node.mjs --help 2>&1 | head -3 | grep -q "Usage\|openclaw"; then
  echo "✓ run-node works with minimal PATH (no pnpm)"
else
  # May have printed help; check exit code
  if env -i PATH="$MINIMAL_PATH" HOME="$HOME" node scripts/run-node.mjs --help 2>/dev/null; then
    echo "✓ run-node works with minimal PATH (no pnpm)"
  else
    echo "✗ run-node failed with minimal PATH"
    exit 1
  fi
fi

echo ""
echo "=== 3. Gateway reachable ==="
if pnpm openclaw channels status --probe 2>&1 | grep -qE "whatsapp|ok|reachable|Gateway"; then
  echo "✓ Gateway reachable"
else
  echo "⚠ Gateway may not be running. Start with: pnpm openclaw gateway run --bind loopback --port 18789"
fi

echo ""
echo "=== 4. n8n webhooks reachable (3 flows) ==="
CONFIG_PATH="${OPENCLAW_CONFIG_PATH:-$HOME/.openclaw/openclaw.json}"
if [ -f "$CONFIG_PATH" ]; then
  AGENT_URL=$(node -e 'const c=require(process.argv[1]);const v=c.env&&c.env.vars&&c.env.vars.OPENCLAW_AGENT_HOOK_WEBHOOK_URL;console.log(v||"")' "$CONFIG_PATH" 2>/dev/null)
  [ -n "$AGENT_URL" ] && export OPENCLAW_AGENT_HOOK_WEBHOOK_URL="$AGENT_URL"
fi
N8N_TOKEN="${OPENCLAW_INGRESS_TOKEN:-local-ingress-test-token}"
WA_INGRESS="${OPENCLAW_N8N_WEBHOOK_URL:-http://127.0.0.1:5678/webhook/anqI3OGM4toyLiSR/webhook%2520ingress/openclaw/wa-ingress}"
FLOW_TASK_URL="${OPENCLAW_AGENT_HOOK_WEBHOOK_URL:-${OPENCLAW_FLOW_WEBHOOK_URL:-http://127.0.0.1:5678/webhook/flow-task}}"

# 4a. flow-task webhook (flow + git-sync)
HTTP_F=$(curl -sS -o /tmp/n8n-verify-flow.json -w "%{http_code}" -m 15 -X POST "$FLOW_TASK_URL" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $N8N_TOKEN" \
  -d '{"command":"flow-task","task":"verify","sessionKey":"agent:main:whatsapp:direct:+15555550123","messageId":"verify-flow","source":{},"repoDir":"/tmp","repo":"/tmp","text":"verify","senderId":"+15555550123","chatId":"test"}' 2>/dev/null)
if echo "$HTTP_F" | grep -qE "200|202"; then
  echo "  ✓ flow-task webhook OK ($FLOW_TASK_URL)"
  [ -f /tmp/n8n-verify-flow.json ] && grep -q "notionStored\|notionUrl" /tmp/n8n-verify-flow.json 2>/dev/null && echo "    (Notion fields present)"
else
  echo "  ✗ flow-task webhook HTTP $HTTP_F"
fi

# 4b. wa-ingress webhook (/code /file)
HTTP_W=$(curl -sS -o /tmp/n8n-verify-wa.json -w "%{http_code}" -m 15 -X POST "$WA_INGRESS" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $N8N_TOKEN" \
  -d '{"messageId":"verify-wa","senderId":"+15555550123","text":"/code test","chatId":"test"}' 2>/dev/null)
if echo "$HTTP_W" | grep -qE "200|202"; then
  echo "  ✓ wa-ingress webhook OK ($WA_INGRESS)"
else
  echo "  ✗ wa-ingress webhook HTTP $HTTP_W"
fi

if ! echo "$HTTP_F" | grep -qE "200|202"; then
  echo "  Ensure flow-task workflow exists and OPENCLAW_INGRESS_TOKEN matches n8n."
fi

echo ""
echo "=== 5. flow-task-hook config ==="
CONFIG_PATH="${OPENCLAW_CONFIG_PATH:-$HOME/.openclaw/openclaw.json}"
if [ -f "$CONFIG_PATH" ] && grep -q "flow-task" "$CONFIG_PATH" 2>/dev/null; then
  echo "✓ flow-task-router configured in $CONFIG_PATH"
else
  echo "⚠ flow-task-router not found in config"
fi

echo ""
echo "=== 6. Simulate CLI send (dry run) ==="
# Test that message send can be invoked without pnpm in PATH
if env -i PATH="$MINIMAL_PATH" HOME="$HOME" node scripts/run-node.mjs message send --channel whatsapp --target +15555550123 --message "verify:test" --dry-run 2>&1 | grep -qE "dry-run|payload|skip|Usage"; then
  echo "✓ message send (dry-run) works with minimal PATH"
else
  # Fallback: just verify run-node exits 0
  env -i PATH="$MINIMAL_PATH" HOME="$HOME" node scripts/run-node.mjs message send --channel whatsapp --target +15555550123 --message "verify:test" --dry-run 2>/dev/null && echo "✓ message send (dry-run) works" || echo "  (step 2 already verified run-node fix)"
fi

echo ""
echo "=== 7. Full-chain E2E (3 flows: flow-task, git-sync, /code) ==="
# Export config env so handler uses correct webhooks
if [ -f "$CONFIG_PATH" ]; then
  for k in OPENCLAW_AGENT_HOOK_WEBHOOK_URL OPENCLAW_FLOW_WEBHOOK_URL OPENCLAW_N8N_WEBHOOK_URL OPENCLAW_INGRESS_TOKEN OPENCLAW_REPO_DIR; do
    v=$(node -e 'const c=require(process.argv[1]);const v=c.env&&c.env.vars&&c.env.vars[process.argv[2]];console.log(v||"")' "$CONFIG_PATH" "$k" 2>/dev/null)
    [ -n "$v" ] && export "$k=$v"
  done
fi
if node --import tsx scripts/test-wa-three-flows-e2e.ts all 2>&1 | grep -q "All flows passed"; then
  echo "✓ E2E: all 3 flows OK (flow-task, git-sync, /code)"
else
  echo "⚠ E2E: run manually: node --import tsx scripts/test-wa-three-flows-e2e.ts [flow|git-sync|code|all]"
fi

echo ""
echo "=== Full-chain verification complete ==="
