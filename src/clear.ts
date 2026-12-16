// Wipes ALL memory saved under the account behind your key. There is no undo.
import { confirm } from "./lib/ask-user.js";
import { MODEL, createClient, loadConfig } from "./lib/client.js";

const CLEAR_MESSAGE = "<<MSA_CLEAR_MEMORY>>";

const config = loadConfig();
console.log("This deletes all memory saved under the pc.0g.ai account behind your key.");
console.log("Every save on that account is wiped, not just this agent's. There is no undo.");

if (!(await confirm("Clear the memory now?"))) {
  console.log("Nothing was cleared.");
  process.exit(0);
}

const client = createClient(config, { maxRetries: 0 });
const res = await client.chat.completions.create({
  model: MODEL,
  messages: [{ role: "user", content: CLEAR_MESSAGE }],
});
console.log(res.choices[0]?.message?.content ?? "Sent.");
