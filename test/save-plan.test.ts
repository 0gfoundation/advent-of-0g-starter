// Offline tests: no network, no API key, no cost.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  CLOSING,
  MAX_SAVE_TOKENS,
  MIN_SAVE_TOKENS,
  PART_REPLY,
  buildSaveMessages,
  checkSaveSize,
  estimateSaveCost,
  parsePrices,
  parseWithArgs,
  splitIntoParts,
  stripGutenberg,
  topUpSamples,
} from "../src/lib/save-plan.js";
import { parseLog } from "../src/lib/log.js";
import { countTokens } from "../src/lib/tokens.js";

const words = (s: string) => s.split(/\s+/).filter(Boolean);

describe("splitIntoParts", () => {
  it("keeps every chunk at or under the limit and loses no words", () => {
    const text = Array.from({ length: 300 }, (_, i) => `Paragraph ${i}. ${"The snow fell on the workshop roof. ".repeat(20)}`).join("\n\n");
    const parts = splitIntoParts(text, countTokens, 4000);
    assert.ok(parts.length > 1);
    for (const p of parts) assert.ok(countTokens(p) <= 4000, `chunk of ${countTokens(p)} tokens`);
    assert.deepEqual(words(parts.join("\n\n")), words(text));
  });

  it("splits on paragraph breaks, not mid paragraph, when it can", () => {
    const a = "alpha ".repeat(30).trim();
    const b = "beta ".repeat(30).trim();
    const c = "gamma ".repeat(30).trim();
    const parts = splitIntoParts([a, b, c].join("\n\n"), countTokens, 70);
    assert.ok(parts.length >= 2);
    for (const p of parts) for (const para of p.split("\n\n")) assert.ok([a, b, c].includes(para));
  });

  it("splits one huge paragraph with no blank lines", () => {
    const text = "jingle bells ".repeat(10_000).trim();
    const parts = splitIntoParts(text, countTokens, 4000);
    assert.ok(parts.length >= 5);
    for (const p of parts) assert.ok(countTokens(p) <= 4000);
    assert.deepEqual(words(parts.join(" ")), words(text));
  });

  it("returns nothing for empty text", () => {
    assert.deepEqual(splitIntoParts("  \n\n  ", countTokens), []);
  });

  it("splits the Christmas Carol sample into parts of about 4,000 tokens", () => {
    const story = stripGutenberg(readFileSync("samples/a-christmas-carol.txt", "utf8"));
    const parts = splitIntoParts(story, countTokens);
    assert.ok(parts.length >= 10);
    for (const p of parts) assert.ok(countTokens(p) <= 4000);
    assert.ok(parts.slice(0, -1).every((p) => countTokens(p) > 3000), "all but the last part are close to 4,000");
  });
});

describe("stripGutenberg", () => {
  it("keeps only the text between the START and END markers", () => {
    const raw = "Licence header\n*** START OF THE PROJECT GUTENBERG EBOOK X ***\n\nThe story.\n\n*** END OF THE PROJECT GUTENBERG EBOOK X ***\nLicence footer";
    assert.equal(stripGutenberg(raw), "The story.");
  });
  it("leaves your own notes alone", () => {
    assert.equal(stripGutenberg("  my notes  "), "my notes");
  });
});

describe("buildSaveMessages", () => {
  const log = parseLog(
    [
      JSON.stringify({ role: "user", content: "My Christmas wish is a calm week to build.", timestamp: "2026-12-24T10:00:00.000Z" }),
      "not json",
      JSON.stringify({ role: "assistant", content: "I will remember that.", timestamp: "2026-12-24T10:00:05.000Z" }),
      JSON.stringify({ role: "system", content: "ignored", timestamp: "" }),
    ].join("\n"),
  );

  it("puts the chat log first, then numbered parts, in one conversation", () => {
    const doc = Array.from({ length: 40 }, (_, i) => `Note ${i}: ${"I like snow and code. ".repeat(40)}`).join("\n\n");
    const plan = buildSaveMessages(log, [doc, "A second short file."], countTokens);
    assert.equal(plan.logTurns, 2);
    assert.equal(plan.messages[0].content, "My Christmas wish is a calm week to build.");
    assert.equal(plan.messages[1].role, "assistant");

    const partMsgs = plan.messages.filter((m) => m.role === "user" && m.content.startsWith("Part "));
    assert.equal(partMsgs.length, plan.parts);
    partMsgs.forEach((m, i) => assert.ok(m.content.startsWith(`Part ${i + 1} of my notes:\n\n`)));
    assert.ok(partMsgs.at(-1)!.content.includes("A second short file."), "parts are numbered across files");

    for (let i = 2; i < plan.messages.length - 1; i += 2) {
      assert.equal(plan.messages[i].role, "user");
      assert.equal(plan.messages[i + 1].content, PART_REPLY);
    }
    assert.deepEqual(plan.messages.at(-1), { role: "user", content: CLOSING });
  });

  it("counts every message in the total", () => {
    const plan = buildSaveMessages(log, ["hello"], countTokens);
    const sum = plan.messages.reduce((n, m) => n + countTokens(m.content), 0);
    assert.equal(plan.totalTokens, sum);
  });
});

describe("66,000-token guard", () => {
  it("refuses anything under 66,000 and says how many more are needed", () => {
    assert.equal(MIN_SAVE_TOKENS, 66_000);
    assert.deepEqual(checkSaveSize(0), { ok: false, reason: "too-small", missing: 66_000 });
    assert.deepEqual(checkSaveSize(65_536), { ok: false, reason: "too-small", missing: 464 });
    assert.deepEqual(checkSaveSize(65_999), { ok: false, reason: "too-small", missing: 1 });
  });

  it("allows 66,000 and above", () => {
    assert.deepEqual(checkSaveSize(66_000), { ok: true, missing: 0 });
    assert.deepEqual(checkSaveSize(120_000), { ok: true, missing: 0 });
  });

  it("refuses a call too big for the context", () => {
    const r = checkSaveSize(MAX_SAVE_TOKENS + 10);
    assert.equal(r.ok, false);
    assert.ok(!r.ok && r.reason === "too-big" && r.over === 10);
  });

  it("the Christmas Carol alone is short, so the other sample is offered", () => {
    const carol = stripGutenberg(readFileSync("samples/a-christmas-carol.txt", "utf8"));
    const cricket = stripGutenberg(readFileSync("samples/the-cricket-on-the-hearth.txt", "utf8"));
    const alone = buildSaveMessages([], [carol], countTokens);
    const check = checkSaveSize(alone.totalTokens);
    assert.equal(check.ok, false);

    const samples = [
      { path: "samples/a-christmas-carol.txt", tokens: countTokens(carol) },
      { path: "samples/the-cricket-on-the-hearth.txt", tokens: countTokens(cricket) },
    ];
    const extra = topUpSamples(["./samples/a-christmas-carol.txt"], samples, check.missing);
    assert.deepEqual(extra, ["samples/the-cricket-on-the-hearth.txt"]);

    const both = buildSaveMessages([], [carol, cricket], countTokens);
    assert.equal(checkSaveSize(both.totalTokens).ok, true);
  });

  it("offers nothing when the samples cannot close the gap", () => {
    assert.deepEqual(topUpSamples([], [{ path: "samples/a.txt", tokens: 10 }], 1000), []);
  });
});

describe("prices and cost", () => {
  it("reads prices.json and estimates a save", () => {
    const prices = parsePrices(JSON.parse(readFileSync("prices.json", "utf8")));
    const cost = estimateSaveCost(100_000, prices, 0);
    assert.ok(Math.abs(cost.input - prices.inputPer1M / 10) < 1e-12);
    assert.ok(Math.abs(cost.memoryWrite - prices.memoryWritePer1M / 10) < 1e-12);
    assert.equal(cost.total, cost.input + cost.memoryWrite + cost.output);
  });

  it("rejects a broken prices file", () => {
    assert.throws(() => parsePrices({ inputPer1M: "2" }));
    assert.throws(() => parsePrices({ inputPer1M: 1, outputPer1M: 1, memoryWritePer1M: -1 }));
  });
});

describe("parseWithArgs", () => {
  it("reads one or more files after --with", () => {
    assert.deepEqual(parseWithArgs(["--with", "notes.md"]), ["notes.md"]);
    assert.deepEqual(parseWithArgs(["--with", "a.md", "b.txt"]), ["a.md", "b.txt"]);
    assert.deepEqual(parseWithArgs(["--with=a.md,b.txt"]), ["a.md", "b.txt"]);
    assert.deepEqual(parseWithArgs([]), []);
  });
});
