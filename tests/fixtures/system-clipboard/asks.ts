// Run by tests/tui/editing/system-clipboard.test.ts with `bun test <this file>`: each test asks for
// the system clipboard and swallows the refusal, so only the preload's check can fail it.
import { test } from "bun:test";
import { createHostClipboard } from "@opentui/core";
import "../../tui/render.ts";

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
