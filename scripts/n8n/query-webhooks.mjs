#!/usr/bin/env node

import pg from "/Users/zgy/Documents/workspace-web3/n8n/node_modules/pg/lib/index.js";

const { Client } = pg;

const workflowIds = ["anqI3OGM4toyLiSR", "3vYx8aFbU4fz4pbi"];

const client = new Client({
  host: "127.0.0.1",
  port: 5432,
  user: "n8n",
  password: "n8npass",
  database: "n8n",
});

await client.connect();
const result = await client.query(
  'select "workflowId", "webhookPath", method, node from webhook_entity where "workflowId" = any($1)',
  [workflowIds],
);
console.log(JSON.stringify(result.rows, null, 2));
await client.end();
