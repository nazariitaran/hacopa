import { describe, expect, test } from "bun:test";
import type { ClipboardService, TerminalClipboardAdapter } from "@opentui/core";
import { appClipboard } from "../../../src/tui/editing/clipboard.ts";
import { memoryClipboard } from "../render.ts";

function terminal(remote: boolean, writes: string[]): TerminalClipboardAdapter {
  return {
    remote,
    writeText(text) {
      writes.push(text);
      return { status: "attempted", capability: "supported" };
    },
    clear: () => ({ status: "attempted", capability: "supported" }),
  };
}

/** A service factory that counts how often it ran, over a memory clipboard's service. */
function counted(service: ClipboardService) {
  const made = { count: 0, disposed: 0 };
  const factory = () => {
    made.count++;
    return { ...service, dispose: async () => void made.disposed++ };
  };
  return { made, factory };
}

describe("on a remote session", () => {
  test("a copy goes to the terminal and never starts the host service", async () => {
    const writes: string[] = [];
    const clipboard = appClipboard(terminal(true, writes), () => {
      throw new Error("the host service cannot start on a headless server");
    });
    expect(await clipboard.copy("over ssh")).toBe(true);
    expect(writes).toEqual(["over ssh"]);
  });

  test("a read is never made and never starts the host service", async () => {
    let made = 0;
    const clipboard = appClipboard(terminal(true, []), () => {
      made++;
      return memoryClipboard().clipboard;
    });
    expect(await clipboard.read()).toEqual({ status: "remote" });
    expect(made).toBe(0);
  });

  test("a copy the terminal cannot take is a failure", async () => {
    const clipboard = appClipboard(
      {
        remote: true,
        writeText: () => ({ status: "not-attempted", capability: "unsupported" }),
        clear: () => ({ status: "not-attempted", capability: "unsupported" }),
      },
      () => memoryClipboard().clipboard,
    );
    expect(await clipboard.copy("x")).toBe(false);
  });
});

describe("on a local session", () => {
  test("the host service starts at the first copy, once, and again after dispose", async () => {
    const memory = memoryClipboard();
    const { made, factory } = counted(memory.clipboard);
    const clipboard = appClipboard(terminal(false, []), factory);
    expect(made.count).toBe(0);
    expect(await clipboard.copy("a")).toBe(true);
    expect(await clipboard.read()).toEqual({ status: "text", text: "a" });
    expect(made.count).toBe(1);
    await clipboard.dispose();
    await clipboard.dispose();
    expect(made.disposed).toBe(1);
    expect(await clipboard.copy("b")).toBe(true);
    expect(made.count).toBe(2);
  });

  test("a host that fails gives a failed copy and a failed read", async () => {
    const { appClipboard: failing } = memoryClipboard({ failing: true });
    expect(await failing.copy("x")).toBe(false);
    expect(await failing.read()).toEqual({ status: "failed" });
  });

  test("an empty host clipboard reads as empty", async () => {
    expect(await memoryClipboard().appClipboard.read()).toEqual({ status: "empty" });
  });
});
