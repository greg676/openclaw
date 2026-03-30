import { describe, expect, test } from "vitest";
import {
  agentCommand,
  connectReq,
  installGatewayTestHooks,
  rpcReq,
  startServerWithClient,
} from "./test-helpers.js";

installGatewayTestHooks({ scope: "suite" });

describe("gateway OpenAI-compatible HTTP auth ignores x-openclaw-scopes", () => {
  test("chat completions no longer treat x-openclaw-scopes as a write gate", async () => {
    const started = await startServerWithClient("secret", {
      openAiChatCompletionsEnabled: true,
    });

    try {
      const connect = await connectReq(started.ws, {
        token: "secret",
        scopes: ["operator.approvals"],
      });
      expect(connect.ok).toBe(true);

      const wsSend = await rpcReq(started.ws, "chat.send", {
        sessionKey: "main",
        message: "hi",
      });
      expect(wsSend.ok).toBe(false);
      expect(wsSend.error?.message).toBe("missing scope: operator.write");

      agentCommand.mockClear();
      agentCommand.mockResolvedValueOnce({ payloads: [{ text: "hello from approvals" }] } as never);
      const httpRes = await fetch(`http://127.0.0.1:${started.port}/v1/chat/completions`, {
        method: "POST",
        headers: {
          authorization: "Bearer secret",
          "content-type": "application/json",
          "x-openclaw-scopes": "operator.approvals",
        },
        body: JSON.stringify({
          model: "openclaw",
          messages: [{ role: "user", content: "hi" }],
        }),
      });

      expect(httpRes.status).toBe(200);
      const body = (await httpRes.json()) as {
        object?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      expect(body.object).toBe("chat.completion");
      expect(body.choices?.[0]?.message?.content).toBe("hello from approvals");
      expect(agentCommand).toHaveBeenCalledTimes(1);

      agentCommand.mockClear();
      agentCommand.mockResolvedValueOnce({ payloads: [{ text: "hello without header" }] } as never);
      const missingHeaderRes = await fetch(`http://127.0.0.1:${started.port}/v1/chat/completions`, {
        method: "POST",
        headers: {
          authorization: "Bearer secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "openclaw",
          messages: [{ role: "user", content: "hi" }],
        }),
      });

      expect(missingHeaderRes.status).toBe(200);
      const missingHeaderBody = (await missingHeaderRes.json()) as {
        object?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      expect(missingHeaderBody.object).toBe("chat.completion");
      expect(missingHeaderBody.choices?.[0]?.message?.content).toBe("hello without header");
      expect(agentCommand).toHaveBeenCalledTimes(1);
    } finally {
      started.ws.close();
      await started.server.close();
      started.envSnapshot.restore();
    }
  });

  test("responses no longer treat x-openclaw-scopes as a write gate", async () => {
    const started = await startServerWithClient("secret", {
      openResponsesEnabled: true,
    });

    try {
      const connect = await connectReq(started.ws, {
        token: "secret",
        scopes: ["operator.approvals"],
      });
      expect(connect.ok).toBe(true);

      const wsSend = await rpcReq(started.ws, "chat.send", {
        sessionKey: "main",
        message: "hi",
      });
      expect(wsSend.ok).toBe(false);
      expect(wsSend.error?.message).toBe("missing scope: operator.write");

      agentCommand.mockClear();
      agentCommand.mockResolvedValueOnce({ payloads: [{ text: "hello from approvals" }] } as never);

      const httpRes = await fetch(`http://127.0.0.1:${started.port}/v1/responses`, {
        method: "POST",
        headers: {
          authorization: "Bearer secret",
          "content-type": "application/json",
          "x-openclaw-scopes": "operator.approvals",
        },
        body: JSON.stringify({
          stream: false,
          model: "openclaw",
          input: "hi",
        }),
      });

      expect(httpRes.status).toBe(200);
      const body = (await httpRes.json()) as {
        object?: string;
        status?: string;
        output?: Array<{
          type?: string;
          role?: string;
          content?: Array<{ type?: string; text?: string }>;
        }>;
      };
      expect(body.object).toBe("response");
      expect(body.status).toBe("completed");
      expect(body.output?.[0]?.type).toBe("message");
      expect(body.output?.[0]?.role).toBe("assistant");
      expect(body.output?.[0]?.content?.[0]?.type).toBe("output_text");
      expect(body.output?.[0]?.content?.[0]?.text).toBe("hello from approvals");
      expect(agentCommand).toHaveBeenCalledTimes(1);

      agentCommand.mockClear();
      agentCommand.mockResolvedValueOnce({ payloads: [{ text: "hello without header" }] } as never);

      const missingHeaderRes = await fetch(`http://127.0.0.1:${started.port}/v1/responses`, {
        method: "POST",
        headers: {
          authorization: "Bearer secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          stream: false,
          model: "openclaw",
          input: "hi",
        }),
      });

      expect(missingHeaderRes.status).toBe(200);
      const missingHeaderBody = (await missingHeaderRes.json()) as {
        object?: string;
        status?: string;
        output?: Array<{
          type?: string;
          role?: string;
          content?: Array<{ type?: string; text?: string }>;
        }>;
      };
      expect(missingHeaderBody.object).toBe("response");
      expect(missingHeaderBody.status).toBe("completed");
      expect(missingHeaderBody.output?.[0]?.type).toBe("message");
      expect(missingHeaderBody.output?.[0]?.role).toBe("assistant");
      expect(missingHeaderBody.output?.[0]?.content?.[0]?.type).toBe("output_text");
      expect(missingHeaderBody.output?.[0]?.content?.[0]?.text).toBe("hello without header");
      expect(agentCommand).toHaveBeenCalledTimes(1);
    } finally {
      started.ws.close();
      await started.server.close();
      started.envSnapshot.restore();
    }
  });
});
