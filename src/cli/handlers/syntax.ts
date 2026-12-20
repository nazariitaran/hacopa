import text from "../../core/markdown/syntax.md" with { type: "text" };
import type { CommandOutput } from "../registry.ts";

export function syntax(): CommandOutput {
  return { value: { text }, text };
}
