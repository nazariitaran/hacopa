// Run by tests/tui/editing/system-clipboard.test.tsx with `bun test <this file>`: each test asks for
// the system clipboard and swallows the refusal, so only the preload's check can fail it. It loads
// no test helper: the guard comes with `@opentui/core` itself.
import { test } from "bun:test";
import { createHostClipboard } from "@opentui/core";

test("asks OpenTUI's host clipboard", () => {
  try {
    createHostClipboard();
  } catch {}
});

test("starts pbpaste", () => {
  try {
    Bun.spawnSync(["pbpaste"]);
  } catch {}
});

test("asks for nothing", () => {});
