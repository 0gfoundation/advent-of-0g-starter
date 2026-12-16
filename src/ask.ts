// Door IV: ask a question in a fresh call with no history.
// Usage: npm run ask -- "What was my Christmas wish?"
import { MODEL, createClient, loadConfig } from "./lib/client.js";

const question = process.argv.slice(2).join(" ").trim();
if (!question) {
  console.error('Usage: npm run ask -- "What was my Christmas wish?"');
  process.exit(1);
}

const config = loadConfig();
const client = createClient(config, { timeoutMs: 5 * 60 * 1000 });

console.log(`Asking ${config.name}: ${question}`);
console.log("Lookups take seconds on a small memory and longer on a big one...\n");

const t0 = Date.now();
const res = await client.chat.completions.create({
  model: MODEL,
  messages: [{ role: "user", content: question }],
});
const seconds = (Date.now() - t0) / 1000;

console.log(`${config.name}: ${res.choices[0]?.message?.content ?? ""}`);
console.log(`\n(took ${seconds.toFixed(1)}s)`);
