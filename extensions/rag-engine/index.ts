import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import { RagEngine } from "./src/engine.js";

const RAG_CONFIG = {
  qdrantUrl: "http://localhost:6333",
  collectionName: "tech-knowledge",
  embeddingModel: "bge-m3",
  ollamaUrl: "http://127.0.0.1:11434",
  chunkSize: 512,
  chunkOverlap: 50,
};

const plugin = {
  id: "rag-engine",
  name: "RAG Engine",

  register(api: OpenClawPluginApi) {
    const rag = new RagEngine(RAG_CONFIG);

    api.registerTool(
      {
        name: "rag_search",
        label: "Knowledge search",
        description:
          "Search the team knowledge base for architecture docs, tech decisions, meeting notes, and code analysis.",
        parameters: Type.Object({
          query: Type.String({ description: "Search query in Chinese or English" }),
          topK: Type.Optional(Type.Number({ description: "Number of results (default 5)" })),
        }),
        async execute(_id: string, params: Record<string, unknown>) {
          const query = params.query as string;
          const topK = (params.topK as number | undefined) ?? 5;
          try {
            const results = await rag.search(query, topK);
            if (results.length === 0) {
              return {
                content: [
                  { type: "text" as const, text: "Knowledge base has no matching results." },
                ],
              };
            }
            const text = results
              .map(
                (r, i) =>
                  `${i + 1}. [${r.source}] ${r.text.slice(0, 300)}... (score: ${(r.score * 100).toFixed(0)}%)`,
              )
              .join("\n");
            return { content: [{ type: "text" as const, text }] };
          } catch (err) {
            return { content: [{ type: "text" as const, text: `RAG search error: ${err}` }] };
          }
        },
      },
      { name: "rag_search" },
    );

    api.registerTool(
      {
        name: "rag_ingest",
        label: "Knowledge ingest",
        description:
          "Add a document to the team knowledge base. Use after important technical decisions or meeting conclusions.",
        parameters: Type.Object({
          content: Type.String({ description: "Document content to ingest" }),
          source: Type.String({
            description: "Source identifier (e.g. meeting-2026-03-28, arch-decision-001)",
          }),
        }),
        async execute(_id: string, params: Record<string, unknown>) {
          const content = params.content as string;
          const source = params.source as string;
          try {
            const count = await rag.ingest(content, source);
            return {
              content: [
                { type: "text" as const, text: `Ingested ${count} chunks from source: ${source}` },
              ],
            };
          } catch (err) {
            return { content: [{ type: "text" as const, text: `RAG ingest error: ${err}` }] };
          }
        },
      },
      { name: "rag_ingest" },
    );
  },
};

export default plugin;
