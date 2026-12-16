# Advent of 0G starter kit

A tiny command line agent on [0GM-2.0](https://pc.0g.ai/models/0gm-2.0) that you grow over the 7 doors of
[Advent of 0G](https://advent.0g.ai). TypeScript, Node 22 or newer, the official `openai` package.

0GM-2.0 stores your conversation history inside the model and recalls it across sessions, quoting the original
messages instead of a summary. Each account can hold up to 120M tokens of memory.

## Set up

```sh
git clone https://github.com/0gfoundation/advent-of-0g-starter
cd advent-of-0g-starter
npm install
cp .env.example .env   # then paste your key: ZG_API_KEY=...
npm run chat
```

Create your API key at [pc.0g.ai](https://pc.0g.ai/dashboard/api-keys) on the same account you claimed your calendar
with. That is where your compute credit on pc.0g.ai lands.

### Keep the campaign header

Every request sends the header `X-0G-Source-Id` with the `sourceId` from `agent.config.json` (`advent-of-0g`). It is
set once, as `defaultHeaders` on the client in `src/lib/client.ts`. **Never remove it or change the `sourceId`: that
header is how your doors get stamped.** If you write your own client, send the same header.

## The doors

### I. The Mailroom

```sh
npm run chat
```

Name your agent in `agent.config.json` (it starts as Comet), then write it a letter: your Christmas wish and three
things about you. Every turn is appended to `data/log.jsonl`. Keep it: Door III saves it.

### II. The Toy Factory

```sh
npm run chat
```

Make `src/chat.ts` yours: a new system prompt, a new feature, your own name for it. Have a real conversation of at
least 5 messages from your own code, and check that `data/log.jsonl` grows with every turn.

### III. The Library

```sh
npm run save -- --with notes.md
# No long notes? Use both sample stories
npm run save -- --with samples/a-christmas-carol.txt samples/the-cricket-on-the-hearth.txt
```

0GM-2.0 writes memory when one multi-turn call passes 65,536 tokens. `npm run save` builds that one call from
`data/log.jsonl` plus your files, split into parts of about 4,000 tokens. It shows the estimated tokens and cost and asks
before it sends. It never sends under 66,000 estimated tokens, and tells you how many more you need. One sample
alone (about 40,000 tokens) is too short, so use both; if a save is still short, it offers to add
`samples/the-cricket-on-the-hearth.txt`. The samples are optional: your own notes make
a better memory. Each save is recorded in `data/saves.jsonl`.

### IV. The Whispering Gallery

```sh
npm run ask -- "What was my Christmas wish?"
```

A fresh call with no history, only your question. It prints the answer and how long it took. Lookups take seconds on a
small memory and longer on a big one. Then ask two more specific questions, one at a time. Run it after your Door III
save.

### V. The Workbench

```sh
uv tool install 0gm-memory
export ZGM_MEMORY_KEY=<your API key>
claude mcp add 0gm-memory -e ZGM_MEMORY_KEY="$ZGM_MEMORY_KEY" -- 0gm-memory serve
0gm-memory save --claude
0gm-memory ask "why did we choose this database?"

# 0gm-memory does not send the campaign header, so also run once today:
npm run ask -- "what did I save today?"
```

[0gm-memory](https://github.com/0gfoundation/0gm-memory) gives Claude Code, Codex, OpenCode and Hermes Agent long-term
memory on 0GM-2.0. A save needs about 70K tokens of sessions. Setup for each agent is in its README.

### VI. The Reindeer Stables

```sh
npm run tool
```

`src/tool.ts` gives the model one function tool, `add_to_gift_list`, stored in `data/gifts.json`, and a loop that runs
the tool and sends the result back. Then write your own tool: add it to the `tools` array and to `runTool`, and ask
something that makes your agent call it.

### VII. The Sleigh Launch

```sh
git push
```

Push your repo (or deploy your app) and paste the link in the Door VII form on [advent.0g.ai](https://advent.0g.ai).
Then ask your Door IV question one more time with `npm run ask` and share your Memory Card.

## All commands

| Command | What it does |
|---|---|
| `npm run chat` | Streamed multi-turn chat. Every turn is appended to `data/log.jsonl` |
| `npm run save -- --with <files...>` | One multi-turn call from your log plus files, to write memory |
| `npm run ask -- "question"` | A fresh call with no history |
| `npm run tool` | The `add_to_gift_list` function tool example |
| `npm run clear` | Asks to confirm, then sends `<<MSA_CLEAR_MEMORY>>` |
| `npm test` | Offline unit tests. No API calls |
| `npm run typecheck` | TypeScript check |

## Good to know

- **Memory belongs to your account.** Each account has its own memory, and nothing in it is shared with another
  account. Everything saved under an account can turn up in its answers, so keep one account per project.
- **Anyone chatting with your agent writes into it.** Memory is written from what is said to the model with your key.
- **Unused memory expires after 30 days.** Any model use within 30 days renews it to a full 30 days.
- **Recall is strong but not complete.** Ask one specific question at a time.
- **Clearing.** `npm run clear` sends `<<MSA_CLEAR_MEMORY>>` as the whole message, which deletes all memory saved under
  that account.
- **Prices.** Memory is billed separately from inference: you pay to write it and to keep it, and reading it back is
  free. `prices.json` holds the prices `npm run save` uses for its estimate. Update it from
  [pc.0g.ai/models/0gm-2.0](https://pc.0g.ai/models/0gm-2.0).
- `.env` and `data/` are gitignored, so your key and your chat log stay out of your repo.

## Licence

[MIT](LICENSE)
