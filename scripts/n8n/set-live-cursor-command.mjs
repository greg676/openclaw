#!/usr/bin/env node

const baseUrl = process.env.N8N_BASE_URL;
const n8nApiKey = process.env.N8N_API_KEY;
const workflowId = process.env.N8N_CURSOR_WORKFLOW_ID || "3vYx8aFbU4fz4pbi";

if (!baseUrl || !n8nApiKey) {
  console.error("Missing N8N_BASE_URL or N8N_API_KEY");
  process.exit(1);
}

const apiBase = `${baseUrl.replace(/\/+$/, "")}/api/v1`;

const request = async (method, endpoint, body) => {
  const init = {
    method,
    headers: {
      "X-N8N-API-KEY": n8nApiKey,
      "Content-Type": "application/json",
    },
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${apiBase}${endpoint}`, init);
  const text = await response.text();
  let parsed = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  if (!response.ok) {
    throw new Error(`${method} ${endpoint} ${response.status} ${JSON.stringify(parsed)}`);
  }
  return parsed;
};

const main = async () => {
  const workflow = await request("GET", `/workflows/${workflowId}`);
  const command = `={{\`node \${$env.CURSOR_EXEC_WRAPPER_PATH || '/Users/zgy/Documents/workspace-web3/openclaw/scripts/n8n/cursor-exec-wrapper.mjs'} --task-id "\${$json.taskId}" --trace-id "\${$json.traceId}" --idempotency-key "\${$json.idempotencyKey}" --intent \${JSON.stringify($json.intent)} --repo \${JSON.stringify($json.repo || '')} --branch \${JSON.stringify($json.branch || '')} --sender-id \${JSON.stringify($json.senderId || '')} --chat-id \${JSON.stringify($json.chatId || '')} --source \${JSON.stringify($json.source || 'whatsapp')} --timeout-sec "\${$json.timeoutSec}"\`}}`;

  for (const node of workflow.nodes) {
    if (node.name === "Execute Command Local Cursor") {
      node.parameters = node.parameters || {};
      node.parameters.command = command;
    }
  }

  await request("PUT", `/workflows/${workflowId}`, {
    name: workflow.name,
    nodes: workflow.nodes,
    connections: workflow.connections,
    settings: workflow.settings || {},
  });
  await request("POST", `/workflows/${workflowId}/activate`);
  console.log("live cursor command updated");
};

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
