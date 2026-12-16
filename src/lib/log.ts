import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export const LOG_PATH = "data/log.jsonl";
export const SAVES_PATH = "data/saves.jsonl";
export const GIFTS_PATH = "data/gifts.json";

export type LogEntry = { role: "user" | "assistant"; content: string; timestamp: string };

export function appendJsonl(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(value) + "\n");
}

export function logTurn(role: LogEntry["role"], content: string, path = LOG_PATH): void {
  appendJsonl(path, { role, content, timestamp: new Date().toISOString() } satisfies LogEntry);
}

export function parseLog(text: string): LogEntry[] {
  const out: LogEntry[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as Partial<LogEntry>;
      if ((e.role === "user" || e.role === "assistant") && typeof e.content === "string" && e.content.trim()) {
        out.push({ role: e.role, content: e.content, timestamp: e.timestamp ?? "" });
      }
    } catch {
      // Skip a broken line instead of failing the whole save.
    }
  }
  return out;
}

export function readLog(path = LOG_PATH): LogEntry[] {
  return existsSync(path) ? parseLog(readFileSync(path, "utf8")) : [];
}
