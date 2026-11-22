import { expect, test } from "bun:test";
import { join } from "node:path";
import { createHostClipboard } from "@opentui/core";
import { systemClipboard } from "../../../src/tui/editing/clipboard.ts";
import { takeSystemClipboardCalls } from "../../system-clipboard.ts";
import { mountPerTest } from "../render.ts";

const mount = mountPerTest();

test("OpenTUI's host clipboard is refused", () => {
  expect(() => createHostClipboard()).toThrow("a test asked for the system clipboard");
  expect(takeSystemClipboardCalls()).toEqual(["clipboardServiceCreate"]);
});

test("the app's system clipboard is refused at its first copy or paste", async () => {
  const setup = await mount(<text content="x" />);
  const clipboard = systemClipboard(setup.renderer);
  expect(takeSystemClipboardCalls()).toEqual([]);
  expect(await clipboard.copy("x")).toBe(false);
  expect(takeSystemClipboardCalls()).toEqual(["clipboardServiceCreate"]);
});

test("the clipboard programs are refused", () => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  expect(() => Bun.spawnSync(["pbpaste"])).toThrow("a test asked for the system clipboard");
  expect(() => Bun.spawn(["/usr/bin/pbcopy"])).toThrow("a test asked for the system clipboard");
  expect(() => execFileSync("xclip", ["-o"])).toThrow("a test asked for the system clipboard");
  expect(takeSystemClipboardCalls()).toEqual(["pbpaste", "pbcopy", "xclip"]);
});

test("a test that asked fails, even when it swallowed the refusal", async () => {
  const fixture = join(import.meta.dir, "../../fixtures/system-clipboard/asks.ts");
  const run = Bun.spawnSync(["bun", "test", fixture], {
    cwd: join(import.meta.dir, "../../.."),
    stdout: "pipe",
    stderr: "pipe",
  });
  const output = `${run.stdout.toString()}${run.stderr.toString()}`;
  expect(run.exitCode).toBe(1);
  expect(output).toContain("(fail) asks OpenTUI's host clipboard");
  expect(output).toContain("(fail) starts pbpaste");
  expect(output).toMatch(/ 1 pass\n 2 fail\n/);
  expect(output).toContain("the test asked for the system clipboard: clipboardServiceCreate");
  expect(output).toContain("the test asked for the system clipboard: pbpaste");
});
