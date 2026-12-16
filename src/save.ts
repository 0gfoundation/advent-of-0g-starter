// Door III: save your chat log and notes to memory in ONE multi-turn call.
// Usage: npm run save -- --with notes.md [more files...]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { confirm } from "./lib/ask-user.js";
import { MODEL, createClient, loadConfig } from "./lib/client.js";
import { SAVES_PATH, appendJsonl, readLog } from "./lib/log.js";
import {
  MIN_SAVE_TOKENS,
  buildSaveMessages,
  checkSaveSize,
  estimateSaveCost,
  parsePrices,
  parseWithArgs,
  stripGutenberg,
  topUpSamples,
} from "./lib/save-plan.js";
import { countTokens } from "./lib/tokens.js";

const fmt = (n: number) => n.toLocaleString("en-US");
const usd = (n: number) => `$${n.toFixed(4)}`;

let files = parseWithArgs(process.argv.slice(2));
for (const f of files) {
  if (!existsSync(f)) {
    console.error(`Cannot find ${f}.`);
    process.exit(1);
  }
}

const log = readLog();
const readDoc = (f: string) => stripGutenberg(readFileSync(f, "utf8"));
let plan = buildSaveMessages(log, files.map(readDoc), countTokens);
let size = checkSaveSize(plan.totalTokens);

// Short? Offer the other sample stories so the save can still reach the size.
if (!size.ok && size.reason === "too-small" && existsSync("samples")) {
  const samples = readdirSync("samples")
    .filter((f) => f.endsWith(".txt"))
    .map((f) => join("samples", f))
    .map((path) => ({ path, tokens: countTokens(readDoc(path)) }));
  const extra = topUpSamples(files, samples, size.missing);
  if (extra.length) {
    console.log(`This save is about ${fmt(size.missing)} tokens short of ${fmt(MIN_SAVE_TOKENS)}.`);
    if (await confirm(`Add ${extra.join(" and ")} to reach it?`)) {
      files = [...files, ...extra];
      plan = buildSaveMessages(log, files.map(readDoc), countTokens);
      size = checkSaveSize(plan.totalTokens);
    }
  }
}

console.log(`Chat log: ${plan.logTurns} turns from data/log.jsonl`);
console.log(`Files: ${files.length ? files.join(", ") : "none"} (${plan.parts} parts of about 4,000 tokens)`);
console.log(`Estimated tokens: ${fmt(plan.totalTokens)} in ${plan.messages.length} messages`);

if (!size.ok) {
  if (size.reason === "too-small") {
    console.log(`\nNot sent. 0GM-2.0 writes memory only when one call passes 65,536 tokens.`);
    console.log(`You need about ${fmt(size.missing)} more tokens. Add longer notes, or more than one file:`);
    console.log(`  npm run save -- --with notes.md samples/a-christmas-carol.txt`);
    console.log(`  npm run save -- --with samples/a-christmas-carol.txt samples/the-cricket-on-the-hearth.txt`);
  } else {
    console.log(`\nNot sent. That is about ${fmt(size.over)} tokens too many for one call. Save fewer files at a time.`);
  }
  process.exit(1);
}

const prices = parsePrices(JSON.parse(readFileSync("prices.json", "utf8")));
const cost = estimateSaveCost(plan.totalTokens, prices);
console.log(
  `Estimated cost: about ${usd(cost.total)} (input ${usd(cost.input)} + memory write ${usd(cost.memoryWrite)} + reply ${usd(cost.output)}), from prices.json`,
);

if (!(await confirm("Send this save to 0GM-2.0?"))) {
  console.log("Not sent.");
  process.exit(0);
}

const config = loadConfig();
// No retries: a retried save would be written and paid for twice.
const client = createClient(config, { timeoutMs: 10 * 60 * 1000, maxRetries: 0 });
const t0 = Date.now();
console.log("Sending. Wait for the reply, this can take a while...");
const res = await client.chat.completions.create({ model: MODEL, messages: plan.messages });
const seconds = (Date.now() - t0) / 1000;

console.log(`\nSaved in ${seconds.toFixed(1)}s.`);
console.log(`${config.name}: ${res.choices[0]?.message?.content ?? ""}`);
if (res.usage) console.log(`Usage: ${fmt(res.usage.prompt_tokens)} prompt tokens, ${fmt(res.usage.completion_tokens)} completion tokens`);

appendJsonl(SAVES_PATH, {
  timestamp: new Date().toISOString(),
  files,
  logTurns: plan.logTurns,
  parts: plan.parts,
  estimatedTokens: plan.totalTokens,
  estimatedCost: Number(cost.total.toFixed(6)),
  seconds,
  id: res.id,
  usage: res.usage ?? null,
});
console.log(`Recorded in ${SAVES_PATH}. Tomorrow, try: npm run ask -- "What was my Christmas wish?"`);
