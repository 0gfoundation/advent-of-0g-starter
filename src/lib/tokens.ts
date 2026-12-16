import { getEncoding } from "js-tiktoken";

// An estimate only: o200k_base is close enough to plan a save, not exact.
const enc = getEncoding("o200k_base");

export const countTokens = (text: string): number => enc.encode(text).length;
