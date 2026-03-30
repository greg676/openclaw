#!/usr/bin/env node
/** Dump the git-sync Execute Command node from workflow for debugging */
import pg from "pg";
const { Client } = pg;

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
    'SELECT id, name, nodes FROM workflow_entity WHERE id = $1',
    ["fLUEXGRNjmmqp1hT"]
  );
  if (res.rows.length === 0) {
    console.error("Workflow not found");
    process.exit(1);
  }
  const nodes = typeof res.rows[0].nodes === "string"
    ? JSON.parse(res.rows[0].nodes)
    : res.rows[0].nodes;
  for (const n of nodes) {
    if (n.type === "n8n-nodes-base.executeCommand" || (n.name && /git|sync/i.test(n.name))) {
      const cmd = n.parameters?.command ?? n.parameters?.commandLine ?? n.parameters?.commands;
      console.log("Node:", n.name || n.id, "type:", n.type);
      console.log("Command (first 500 chars):", String(cmd).slice(0, 500));
      console.log("---");
    }
  }
  await client.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
