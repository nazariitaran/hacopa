import { afterEach, describe, expect, test } from "bun:test";
import { createDefaultOpenTuiKeymap, createOpenTuiKeymap } from "@opentui/keymap/opentui";
import { useEffect } from "react";
import { renderersPerTest, step } from "./harness.ts";

const mount = renderersPerTest();

const original = { log: console.log, warn: console.warn, error: console.error };
afterEach(() => {
  Object.assign(console, original);
});

function spyConsole() {
  const calls: string[] = [];
  console.log = (...args: unknown[]) => calls.push(`log ${args.join(" ")}`);
  console.warn = (...args: unknown[]) => calls.push(`warn ${args.join(" ")}`);
  console.error = (...args: unknown[]) => calls.push(`error ${args.join(" ")}`);
  return calls;
}

function Noisy() {
  useEffect(() => {
    console.log("from log");
    console.warn("from warn");
    console.error("from error");
  }, []);
  return <text content="app" />;
}

describe("console output", () => {
  test("in console-overlay mode, OpenTUI replaces the global console and keeps the lines off screen", async () => {
    const before = globalThis.console;
    const setup = await mount(<Noisy />, { consoleMode: "console-overlay" });
    const during = globalThis.console;
    const frame = await step(setup);
    const cached = setup.renderer.console.getCachedLogs();

    expect(during).not.toBe(before);
    expect(cached).toContain("LOG from log");
    expect(cached).toContain("WARN from warn");
    expect(cached).toContain("ERROR from error");
    expect(frame).toContain("app");
    expect(frame).not.toContain("from log");

    setup.renderer.console.show();
    const shown = await step(setup);
    expect(shown).toContain("from error");

    await setup.dispose();
    expect(globalThis.console).toBe(before);
  });

  test("in disabled mode, console calls reach whatever the app installed on the global console", async () => {
    const calls = spyConsole();
    const setup = await mount(<Noisy />, { consoleMode: "disabled" });
    const frame = await step(setup);
    expect(calls).toEqual(["log from log", "warn from warn", "error from error"]);
    expect(frame).not.toContain("from");
  });

  test("testRender defaults to the disabled mode", async () => {
    const calls = spyConsole();
    const setup = await mount(<Noisy />);
    await step(setup);
    expect(setup.renderer.consoleMode).toBe("disabled");
    expect(calls).toHaveLength(3);
  });
});

describe("keymap diagnostics", () => {
  const layer = { bindings: [{ key: "x", cmd: "noop", bogus: true }] };

  test("a warning goes to console.warn when nothing listens for it", async () => {
    const calls = spyConsole();
    const setup = await mount(<text content="app" />);
    const keymap = createDefaultOpenTuiKeymap(setup.renderer);
    keymap.registerLayer(layer);
    expect(calls.some((line) => line.startsWith("warn [unknown-binding-field]"))).toBe(true);
  });

  test("a warning goes only to the keymap's warning listener once one is registered", async () => {
    const calls = spyConsole();
    const setup = await mount(<text content="app" />);
    const keymap = createDefaultOpenTuiKeymap(setup.renderer);
    const warnings: { code: string; message: string }[] = [];
    keymap.on("warning", ({ code, message }) => warnings.push({ code, message }));
    keymap.registerLayer(layer);
    expect(calls).toEqual([]);
    expect(warnings.map((w) => w.code)).toEqual(["unknown-binding-field"]);
    expect(warnings[0]?.message).toContain("bogus");
  });

  test("an error goes to console.error, or to the keymap's error listener", async () => {
    const calls = spyConsole();
    const setup = await mount(<text content="app" />);
    // A keymap with no binding parsers cannot parse any binding.
    const bare = createOpenTuiKeymap(setup.renderer);
    bare.registerLayer({ bindings: [{ key: "x", cmd: "noop" }] });
    expect(calls.some((line) => line.startsWith("error [binding-parse-error]"))).toBe(true);

    calls.length = 0;
    const listened = createOpenTuiKeymap(setup.renderer);
    const errors: string[] = [];
    listened.on("error", ({ code }) => errors.push(code));
    listened.registerLayer({ bindings: [{ key: "x", cmd: "noop" }] });
    expect(calls).toEqual([]);
    expect(errors).toEqual(["binding-parse-error"]);
  });
});
