#!/usr/bin/env node
/**
 * Update the "Build Client Response" Code node in the OpenClaw Agent Hook workflow
 * to correctly extract notionUrl from "Create Notion Task" output.
 *
 * Uses Postgres (Docker n8n-postgres). Run from repo root.
 *
 * Usage:
 *   node scripts/n8n/update-build-client-response.mjs
 *
 * Env: PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE (default: 127.0.0.1, 5432, n8n, n8npass, n8n)
 */

import pg from "pg";

const { Client } = pg;

const WORKFLOW_ID = "fLUEXGRNjmmqp1hT";
const NODE_ID = "Code_Build_Response";
const NODE_NAME = "Build Client Response";

const NEW_JS_CODE = `// Get Notion response: from Create Notion Task output (items or $())
let notion = items[0]?.json;
if (!notion || !notion.url) {
  try { notion = $('Create Notion Task').first().json; } catch (_) {}
}
const notionUrl = (notion && notion.url) ? String(notion.url).trim() : '';
// Get task from Process Flow Task
let proc = {};
try { proc = $('Process Flow Task').first().json; } catch (_) {
  proc = items[0]?.json || {};
}
const task = proc.task || proc.text || '';
const messageId = proc.messageId || '';

return [{
  json: {
    ok: true,
    command: 'flow-task',
    task: task,
    notionStored: !!notionUrl,
    notionUrl: notionUrl,
    messageId: messageId
  }
}];`;

const client = new Client({
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || "5432"),
  user: process.env.PGUSER || "n8n",
  password: process.env.PGPASSWORD || "n8npass",
  database: process.env.PGDATABASE || "n8n",
});

async function main() {
  await client.connect();

  const res = await client.query(
    'SELECT id, name, nodes, connections FROM workflow_entity WHERE id = $1',
    [WORKFLOW_ID]
  );

  if (res.rows.length === 0) {
    console.error("Workflow not found:", WORKFLOW_ID);
    process.exit(1);
  }

  const row = res.rows[0];
  const nodes = typeof row.nodes === "string" ? JSON.parse(row.nodes) : row.nodes;

  const idx = nodes.findIndex(
    (n) => n.id === NODE_ID || n.name === NODE_NAME
  );
  if (idx === -1) {
    console.error("Node not found:", NODE_NAME, "/", NODE_ID);
    process.exit(1);
  }

  const node = nodes[idx];
  if (node.type !== "n8n-nodes-base.code") {
    console.error("Node is not a Code node:", node.type);
    process.exit(1);
  }

  const oldCode = node.parameters?.jsCode || "";
  node.parameters = node.parameters || {};
  node.parameters.jsCode = NEW_JS_CODE;

  const updatedNodes = JSON.stringify(nodes);

  await client.query(
    'UPDATE workflow_entity SET nodes = $1, "updatedAt" = NOW() WHERE id = $2',
    [updatedNodes, WORKFLOW_ID]
  );

  console.log("Updated workflow:", row.name, "(" + WORKFLOW_ID + ")");
  console.log("Node:", NODE_NAME);
  console.log("Previous jsCode length:", oldCode.length);
  console.log("New jsCode length:", NEW_JS_CODE.length);
  console.log("");
  console.log("Next: restart n8n (or reload the workflow in n8n UI) to pick up changes.");
  console.log("If still 'Notion未配置', check n8n Executions: is Create Notion Task succeeding?");

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
