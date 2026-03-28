import { randomUUID } from "node:crypto";
import { QdrantClient } from "@qdrant/js-client-rest";

export type RagConfig = {
  qdrantUrl: string;
  collectionName: string;
  embeddingModel: string;
  ollamaUrl: string;
  chunkSize: number;
  chunkOverlap: number;
};

export type SearchResult = {
  text: string;
  source: string;
  score: number;
};

export class RagEngine {
  private client: QdrantClient;
  private config: RagConfig;
  private initialized = false;

  constructor(config: RagConfig) {
    this.config = config;
    this.client = new QdrantClient({ url: config.qdrantUrl });
  }

  private async ensureCollection(): Promise<void> {
    if (this.initialized) return;
    const collections = await this.client.getCollections();
    const exists = collections.collections.some((c) => c.name === this.config.collectionName);
    if (!exists) {
      await this.client.createCollection(this.config.collectionName, {
        vectors: { size: 1024, distance: "Cosine" },
      });
      await this.client.createPayloadIndex(this.config.collectionName, {
        field_name: "source",
        field_schema: "keyword",
      });
      await this.client.createPayloadIndex(this.config.collectionName, {
        field_name: "created_at",
        field_schema: "integer",
      });
    }
    this.initialized = true;
  }

  private async embed(text: string): Promise<number[]> {
    const res = await fetch(`${this.config.ollamaUrl}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: this.config.embeddingModel, input: text }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Ollama embed failed: ${res.status} ${errText}`);
    }
    const data = (await res.json()) as { embeddings: number[][] };
    const vec = data.embeddings?.[0];
    if (!vec) throw new Error("Ollama embed returned no vector");
    return vec;
  }

  private chunk(text: string): string[] {
    const { chunkSize, chunkOverlap } = this.config;
    const chunks: string[] = [];
    let start = 0;
    while (start < text.length) {
      const end = Math.min(start + chunkSize, text.length);
      chunks.push(text.slice(start, end));
      start += chunkSize - chunkOverlap;
    }
    return chunks;
  }

  async search(query: string, topK: number): Promise<SearchResult[]> {
    await this.ensureCollection();
    const vector = await this.embed(query);
    const results = await this.client.search(this.config.collectionName, {
      vector,
      limit: topK,
      with_payload: true,
    });
    return results.map((r) => ({
      text: (r.payload?.text as string) ?? "",
      source: (r.payload?.source as string) ?? "unknown",
      score: r.score ?? 0,
    }));
  }

  async ingest(content: string, source: string): Promise<number> {
    await this.ensureCollection();
    const chunks = this.chunk(content);
    const now = Date.now();
    const points = await Promise.all(
      chunks.map(async (text) => {
        const vector = await this.embed(text);
        return { id: randomUUID(), vector, payload: { text, source, created_at: now } };
      }),
    );
    await this.client.upsert(this.config.collectionName, { points });
    return chunks.length;
  }
}
