// Offline: a fake fetch catches the request, so nothing leaves your machine.
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { BASE_URL, DEFAULT_SOURCE_ID, MODEL, SOURCE_HEADER, createClient, loadConfig } from "../src/lib/client.js";

describe("client", () => {
  it("agent.config.json keeps the campaign source id", () => {
    assert.equal(loadConfig().sourceId, DEFAULT_SOURCE_ID);
  });

  it("sends X-0G-Source-Id from agent.config.json on every request", async () => {
    const seen: { url: string; headers: Headers }[] = [];
    const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(input instanceof Request ? input.url : input), headers: new Headers(init?.headers) });
      const body = {
        id: "test",
        object: "chat.completion",
        created: 0,
        model: MODEL,
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "ok" } }],
      };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const client = createClient(
      { name: "Comet", systemPrompt: "", sourceId: "advent-of-0g" },
      { apiKey: "test-key-not-real", fetch: fakeFetch, maxRetries: 0 },
    );
    await client.chat.completions.create({ model: MODEL, messages: [{ role: "user", content: "hi" }] });
    await client.chat.completions.create({ model: MODEL, messages: [{ role: "user", content: "again" }] });

    assert.equal(seen.length, 2);
    for (const req of seen) {
      assert.equal(req.url, `${BASE_URL}/chat/completions`);
      assert.equal(req.headers.get(SOURCE_HEADER), "advent-of-0g");
    }
  });
});
