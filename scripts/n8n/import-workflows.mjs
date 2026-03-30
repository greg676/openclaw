#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const repoRoot = process.cwd();
const ingressPath = path.join(repoRoot, "docs/automation/examples/n8n-wa-ingress.workflow.json");
const executePath = path.join(
  repoRoot,
  "docs/automation/examples/n8n-cursor-execute.workflow.json",
);

const baseUrl = process.env.N8N_BASE_URL;
const apiKey = process.env.N8N_API_KEY;
const ingressToken = process.env.OPENCLAW_INGRESS_TOKEN || process.env.OPENCLAW_HOOKS_TOKEN || "";
const ingressCredentialName =
  process.env.OPENCLAW_INGRESS_CREDENTIAL_NAME || "wa_ingress_header_auth";
const shouldActivate = process.argv.includes("--activate");

if (!baseUrl || !apiKey) {
  console.error("Missing required environment variables: N8N_BASE_URL and N8N_API_KEY");
  process.exit(1);
}

const apiBase = `${baseUrl.replace(/\/+$/, "")}/api/v1`;

const readJson = async (filePath) => JSON.parse(await readFile(filePath, "utf8"));

const sanitizeForCreate = (workflow) => {
  const cloned = structuredClone(workflow);
  delete cloned.id;
  delete cloned.versionId;
  delete cloned.createdAt;
  delete cloned.updatedAt;
  delete cloned.meta;
  delete cloned.active;
  delete cloned.tags;
  return cloned;
};

const request = async (method, endpoint, body) => {
  const init = {
    method,
    headers: {
      "X-N8N-API-KEY": apiKey,
      "Content-Type": "application/json",
    },
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${apiBase}${endpoint}`, init);

  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }

  if (!response.ok) {
    throw new Error(
      `n8n API ${method} ${endpoint} failed (${response.status}): ${JSON.stringify(parsed)}`,
    );
  }

  return parsed;
};

const findNodeByName = (workflow, nodeName) => {
  const node = workflow.nodes.find((candidate) => candidate.name === nodeName);
  if (!node) {
    throw new Error(`Unable to find node "${nodeName}" in workflow "${workflow.name}"`);
  }
  return node;
};

const ensureIngressHeaderCredential = async (token) => {
  if (!token) {
    return null;
  }
  const credentialName = ingressCredentialName;
  const list = await request("GET", "/credentials?limit=200");
  const existing = (list.data || []).find(
    (item) => item.type === "httpHeaderAuth" && item.name === credentialName,
  );
  if (existing) {
    return { id: existing.id, name: existing.name };
  }
  const created = await request("POST", "/credentials", {
    name: credentialName,
    type: "httpHeaderAuth",
    data: {
      name: "Authorization",
      value: `Bearer ${token}`,
    },
  });
  return { id: created.id, name: created.name };
};

const main = async () => {
  const ingressWorkflow = sanitizeForCreate(await readJson(ingressPath));
  const executeWorkflow = sanitizeForCreate(await readJson(executePath));

  console.log("Creating cursor_execute workflow...");
  const createdExecute = await request("POST", "/workflows", executeWorkflow);
  const executeWorkflowId = createdExecute.id;
  if (!executeWorkflowId) {
    throw new Error("Create cursor_execute returned no workflow id.");
  }
  console.log(`Created cursor_execute: ${executeWorkflowId}`);

  console.log("Creating wa_ingress workflow...");
  const createdIngress = await request("POST", "/workflows", ingressWorkflow);
  const ingressWorkflowId = createdIngress.id;
  if (!ingressWorkflowId) {
    throw new Error("Create wa_ingress returned no workflow id.");
  }
  console.log(`Created wa_ingress: ${ingressWorkflowId}`);

  console.log("Linking wa_ingress -> cursor_execute...");
  const latestIngress = await request("GET", `/workflows/${ingressWorkflowId}`);
  const ingressNode = findNodeByName(latestIngress, "Execute Workflow Cursor");
  ingressNode.parameters = ingressNode.parameters || {};
  ingressNode.parameters.workflowId = {
    __rl: true,
    mode: "id",
    value: executeWorkflowId,
  };
  const webhookNode = findNodeByName(latestIngress, "Webhook Ingress");
  const headerCredential = await ensureIngressHeaderCredential(ingressToken);
  webhookNode.parameters = webhookNode.parameters || {};
  if (headerCredential) {
    webhookNode.parameters.authentication = "headerAuth";
    webhookNode.credentials = {
      ...webhookNode.credentials,
      httpHeaderAuth: {
        id: headerCredential.id,
        name: headerCredential.name,
      },
    };
  } else {
    webhookNode.parameters.authentication = "none";
    if (webhookNode.credentials?.httpHeaderAuth) {
      delete webhookNode.credentials.httpHeaderAuth;
    }
  }

  const updatePayload = {
    name: latestIngress.name,
    nodes: latestIngress.nodes,
    connections: latestIngress.connections,
    settings: latestIngress.settings || {},
  };
  await request("PUT", `/workflows/${ingressWorkflowId}`, updatePayload);
  console.log("Linked execute sub-workflow id successfully.");

  if (shouldActivate) {
    console.log("Activating workflows...");
    await request("POST", `/workflows/${executeWorkflowId}/activate`);
    await request("POST", `/workflows/${ingressWorkflowId}/activate`);
    console.log("Activated both workflows.");
  }

  console.log("\nDone.");
  console.log(`wa_ingress workflow id: ${ingressWorkflowId}`);
  console.log(`cursor_execute workflow id: ${executeWorkflowId}`);
  console.log("Next: set n8n credentials/env vars and run a webhook test.");
};

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
