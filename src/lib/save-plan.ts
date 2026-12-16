// Pure helpers for `npm run save`. No network here, so they are easy to test.
import type { LogEntry } from "./log.js";

/** 0GM-2.0 writes memory once one multi-turn call passes 65,536 tokens. */
export const MEMORY_WRITE_TOKENS = 65_536;
/** Our token count is an estimate, so we never send a save under this. */
export const MIN_SAVE_TOKENS = 66_000;
/** The 0GM-2.0 context is 262,144 tokens. Stay well under it. */
export const MAX_SAVE_TOKENS = 250_000;
export const PART_TOKENS = 4_000;

export type Counter = (text: string) => number;
export type Message = { role: "user" | "assistant"; content: string };

export type Prices = {
  inputPer1M: number;
  outputPer1M: number;
  memoryWritePer1M: number;
};

/** Drops the Project Gutenberg header and licence so only the story is saved. */
export function stripGutenberg(text: string): string {
  const start = text.search(/\*\*\* START OF [^\n]*\*\*\*/);
  const end = text.search(/\*\*\* END OF [^\n]*\*\*\*/);
  if (start < 0) return text.trim();
  const from = text.indexOf("\n", start) + 1;
  return text.slice(from, end > start ? end : undefined).trim();
}

/**
 * Greedily packs pieces joined by `sep` into chunks of at most `max` tokens.
 * Each piece is counted once (with its separator), so this stays fast on long
 * documents; the final check re-counts a chunk in the rare case it ran over.
 */
function pack(pieces: string[], sep: string, max: number, count: Counter): string[] {
  const out: string[] = [];
  let cur = "";
  let curTokens = 0;
  for (const piece of pieces) {
    const pieceTokens = cur ? count(sep + piece) : count(piece);
    if (cur && curTokens + pieceTokens > max) {
      out.push(cur);
      cur = piece;
      curTokens = count(piece);
    } else {
      cur = cur ? cur + sep + piece : piece;
      curTokens += pieceTokens;
    }
  }
  if (cur) out.push(cur);
  // Token counts are not always additive. Halve any chunk that ended up over.
  return out.flatMap((c) => (count(c) > max && pieces.length > 1 ? halve(c, sep, max, count) : [c]));
}

function halve(chunk: string, sep: string, max: number, count: Counter): string[] {
  const pieces = chunk.split(sep);
  if (pieces.length < 2) return [chunk];
  const mid = Math.ceil(pieces.length / 2);
  return [pieces.slice(0, mid).join(sep), pieces.slice(mid).join(sep)].flatMap((c) =>
    count(c) > max ? halve(c, sep, max, count) : [c],
  );
}

/**
 * Splits text into chunks of about `max` tokens, on paragraph breaks where it
 * can. A paragraph that is too long on its own is split by lines, then words.
 */
export function splitIntoParts(text: string, count: Counter, max = PART_TOKENS): string[] {
  const paragraphs: string[] = [];
  for (const p of text.replace(/\r\n/g, "\n").split(/\n\s*\n/)) {
    const para = p.trim();
    if (!para) continue;
    if (count(para) <= max) {
      paragraphs.push(para);
      continue;
    }
    for (const line of pack(para.split("\n"), "\n", max, count)) {
      if (count(line) <= max) paragraphs.push(line);
      else paragraphs.push(...pack(line.split(/\s+/), " ", max, count));
    }
  }
  return pack(paragraphs, "\n\n", max, count);
}

export const partHeader = (n: number) => `Part ${n} of my notes:`;
export const PART_REPLY = "Noted.";
export const CLOSING = "That is all of my notes for now. Thank you for keeping them.";

export type SavePlan = {
  messages: Message[];
  parts: number;
  logTurns: number;
  totalTokens: number;
};

/** One multi-turn call: the chat log first, then every document as numbered parts. */
export function buildSaveMessages(log: LogEntry[], documents: string[], count: Counter, max = PART_TOKENS): SavePlan {
  const messages: Message[] = log.map((e) => ({ role: e.role, content: e.content }));
  let parts = 0;
  for (const doc of documents) {
    for (const chunk of splitIntoParts(doc, count, max)) {
      parts++;
      messages.push({ role: "user", content: `${partHeader(parts)}\n\n${chunk}` });
      messages.push({ role: "assistant", content: PART_REPLY });
    }
  }
  messages.push({ role: "user", content: CLOSING });
  const totalTokens = messages.reduce((n, m) => n + count(m.content), 0);
  return { messages, parts, logTurns: log.length, totalTokens };
}

export type SizeCheck =
  | { ok: true; missing: 0 }
  | { ok: false; reason: "too-small"; missing: number }
  | { ok: false; reason: "too-big"; over: number; missing: 0 };

/** The guard: a save is only sent between 66,000 and 250,000 estimated tokens. */
export function checkSaveSize(totalTokens: number): SizeCheck {
  if (totalTokens < MIN_SAVE_TOKENS) return { ok: false, reason: "too-small", missing: MIN_SAVE_TOKENS - totalTokens };
  if (totalTokens > MAX_SAVE_TOKENS) return { ok: false, reason: "too-big", over: totalTokens - MAX_SAVE_TOKENS, missing: 0 };
  return { ok: true, missing: 0 };
}

export type CostEstimate = { input: number; memoryWrite: number; output: number; total: number };

/**
 * Rough cost of one save: every token is read as input and written to memory
 * once, plus a short reply. Real usage can differ, so treat it as a guide.
 */
export function estimateSaveCost(totalTokens: number, prices: Prices, replyTokens = 500): CostEstimate {
  const input = (totalTokens / 1_000_000) * prices.inputPer1M;
  const memoryWrite = (totalTokens / 1_000_000) * prices.memoryWritePer1M;
  const output = (replyTokens / 1_000_000) * prices.outputPer1M;
  return { input, memoryWrite, output, total: input + memoryWrite + output };
}

export function parsePrices(json: unknown): Prices {
  const p = json as Partial<Prices>;
  for (const k of ["inputPer1M", "outputPer1M", "memoryWritePer1M"] as const) {
    if (typeof p?.[k] !== "number" || !Number.isFinite(p[k]) || p[k]! < 0) {
      throw new Error(`prices.json: "${k}" must be a number (US dollars per 1M tokens).`);
    }
  }
  return { inputPer1M: p.inputPer1M!, outputPer1M: p.outputPer1M!, memoryWritePer1M: p.memoryWritePer1M! };
}

/** Reads `--with a.md b.txt` (and `--with=a.md`) from the command line. */
export function parseWithArgs(argv: string[]): string[] {
  const files: string[] = [];
  let collecting = false;
  for (const arg of argv) {
    if (arg === "--with") {
      collecting = true;
    } else if (arg.startsWith("--with=")) {
      files.push(...arg.slice("--with=".length).split(",").filter(Boolean));
      collecting = true;
    } else if (arg.startsWith("--")) {
      collecting = false;
    } else if (collecting) {
      files.push(arg);
    }
  }
  return files;
}

/** Samples not already chosen, smallest first: offered when a save is short. */
export function topUpSamples(chosen: string[], available: { path: string; tokens: number }[], missing: number): string[] {
  const norm = (p: string) => p.replace(/^\.\//, "");
  const taken = new Set(chosen.map(norm));
  const pick: string[] = [];
  let got = 0;
  for (const s of [...available].sort((a, b) => a.tokens - b.tokens)) {
    if (got >= missing) break;
    if (taken.has(norm(s.path))) continue;
    pick.push(s.path);
    got += s.tokens;
  }
  return got >= missing ? pick : [];
}
