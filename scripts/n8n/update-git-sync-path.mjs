#!/usr/bin/env node
/**
 * Update the git-sync Execute Command node in the OpenClaw Agent Hook workflow
 * to use the container path /workspace/sleekflow (or N8N_SLEEKFLOW_PATH env).
 *
 * Run after adding workspace-sleekflow volume mount to n8n docker-compose.
 * Uses Postgres (Docker n8n-postgres). Run from repo root.
 *
 * Usage:
 *   node scripts/n8n/update-git-sync-path.mjs
 *
 * Env: PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE (default: 127.0.0.1, 5432, n8n, n8npass, n8n)
 */

import pg from "pg";

const { Client } = pg;

const WORKFLOW_ID = "fLUEXGRNjmmqp1hT";
const HOST_PATH = "/Users/zgy/Documents/workspace-sleekflow";
const CONTAINER_PATH = "${N8N_SLEEKFLOW_PATH:-/workspace/sleekflow}";

const client = new Client({
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || "5432"),
  user: process.env.PGUSER || "n8n",
  password: process.env.PGPASSWORD || "n8npass",
  database: process.env.PGDATABASE || "n8n",
});

const PATH_RE = new RegExp(
  HOST_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  "g"
);

function replaceInObject(obj, path = "") {
  let count = 0;
  if (typeof obj === "string") {
    if (obj.includes(HOST_PATH)) {
      return [obj.replace(PATH_RE, CONTAINER_PATH), 1];
    }
    return [obj, 0];
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const [v, c] = replaceInObject(obj[i], `${path}[${i}]`);
      obj[i] = v;
      count += c;
    }
    return [obj, count];
  }
  if (obj && typeof obj === "object") {
    for (const k of Object.keys(obj)) {
      const [v, c] = replaceInObject(obj[k], path ? `${path}.${k}` : k);
      obj[k] = v;
      count += c;
    }
    return [obj, count];
  }
  return [obj, 0];
}

async function main() {
  await client.connect();

  const res = await client.query(
    'SELECT id, name, nodes FROM workflow_entity WHERE id = $1',
    [WORKFLOW_ID]
  );

  if (res.rows.length === 0) {
    console.error("Workflow not found:", WORKFLOW_ID);
    process.exit(1);
  }

  const row = res.rows[0];
  const nodes = typeof row.nodes === "string" ? JSON.parse(row.nodes) : row.nodes;

  const [, count] = replaceInObject(nodes);

  if (count === 0) {
    console.log("No workspace-sleekflow path found in workflow.");
    console.log("Workflow may already use container path.");
    await client.end();
    return;
  }

  console.log("Replaced", count, "occurrence(s):", HOST_PATH, "->", CONTAINER_PATH);

  const updatedNodes = JSON.stringify(nodes);
  await client.query(
    'UPDATE workflow_entity SET nodes = $1, "updatedAt" = NOW() WHERE id = $2',
    [updatedNodes, WORKFLOW_ID]
  );

  console.log("");
  console.log("Workflow updated:", row.name, "(" + WORKFLOW_ID + ")");
  console.log("Next: restart n8n (docker compose up -d) and test /git-sync.");

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
