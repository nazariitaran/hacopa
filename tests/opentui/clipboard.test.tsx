import { describe, expect, test } from "bun:test";
import {
  type ClipboardReadResult,
  createClipboard,
  createRendererClipboardAdapter,
  type HostClipboardService,
  type InputRenderable,
  PasteEvent,
  type Selection,
  type TerminalClipboardAdapter,
  type TextareaRenderable,
} from "@opentui/core";
import { useSelectionHandler } from "@opentui/react";
import { renderersPerTest, step } from "./harness.ts";

const mount = renderersPerTest();
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// A host clipboard and a terminal adapter that only remember what they were given, so no test reaches
// the system clipboard or writes OSC 52.
function memoryClipboard(remote: boolean) {
  let stored: string | null = null;
  const terminalWrites: string[] = [];
  const host: HostClipboardService = {
    maxWriteBytes: 1 << 20,
    async read(): Promise<ClipboardReadResult> {
      if (stored === null) return { status: "empty" };
      return {
        status: "read",
        representation: { mimeType: "text/plain", bytes: encoder.encode(stored) },
      };
    },
    async writeText(text) {
      stored = text;
      return { status: "written" };
    },
    async clear() {
      stored = null;
      return { status: "cleared" };
    },
    async dispose() {},
  };
  const terminal: TerminalClipboardAdapter = {
    remote,
    writeText(text) {
      terminalWrites.push(text);
      return { status: "attempted", capability: "supported" };
    },
    clear() {
      return { status: "attempted", capability: "supported" };
    },
  };
  return {
    clipboard: createClipboard({ host, terminal }),
    hostText: () => stored,
    terminalWrites,
  };
}

async function readText(clipboard: ReturnType<typeof createClipboard>): Promise<string | null> {
  const result = await clipboard.read({ preferredTypes: ["text/plain"] });
  return result.status === "read" ? decoder.decode(result.representation.bytes) : result.status;
}

describe("the clipboard service", () => {
  test("exports createClipboard, createHostClipboard and createRendererClipboardAdapter", async () => {
    const core = await import("@opentui/core");
    expect(typeof core.createClipboard).toBe("function");
    expect(typeof core.createHostClipboard).toBe("function");
    expect(typeof core.createRendererClipboardAdapter).toBe("function");
    expect("createMemoryClipboard" in core).toBe(false);
  });

  test("best-available writes the host clipboard locally and OSC 52 only on a remote session", async () => {
    const local = memoryClipboard(false);
    const localResult = await local.clipboard.writeText("a", { destination: "best-available" });
    expect(localResult.host.status).toBe("written");
    expect(localResult.terminal.status).toBe("not-attempted");
    expect(local.terminalWrites).toEqual([]);

    const remote = memoryClipboard(true);
    const remoteResult = await remote.clipboard.writeText("b", { destination: "best-available" });
    expect(remoteResult.host.status).toBe("not-attempted");
    expect(remoteResult.terminal.status).toBe("attempted");
    expect(remote.terminalWrites).toEqual(["b"]);
  });

  test("a read always asks the host clipboard, also on a remote session", async () => {
    const remote = memoryClipboard(true);
    await remote.clipboard.writeText("host text", {
      destination: "host-only",
      allowRemoteHost: true,
    });
    expect(await readText(remote.clipboard)).toBe("host text");
  });

  test("best-available falls back to OSC 52 when the host clipboard is unsupported", async () => {
    const terminalWrites: string[] = [];
    const clipboard = createClipboard({
      host: {
        maxWriteBytes: 1 << 20,
        read: async () => ({ status: "unsupported" }),
        writeText: async () => ({ status: "unsupported" }),
        clear: async () => ({ status: "unsupported" }),
        dispose: async () => {},
      },
      terminal: {
        remote: false,
        writeText(text) {
          terminalWrites.push(text);
          return { status: "attempted", capability: "supported" };
        },
        clear: () => ({ status: "attempted", capability: "supported" }),
      },
    });
    const result = await clipboard.writeText("c", { destination: "best-available" });
    expect(result.host.status).toBe("unsupported");
    expect(result.terminal.status).toBe("attempted");
    expect(terminalWrites).toEqual(["c"]);
  });

  test("the renderer adapter reports a test renderer as local", async () => {
    const setup = await mount(<text content="x" />);
    const adapter = createRendererClipboardAdapter(setup.renderer);
    expect(adapter.remote).toBe(false);
  });
});

function CopyOnSelect({ onSelect }: { onSelect: (text: string) => void }) {
  useSelectionHandler((selection: Selection) => onSelect(selection.getSelectedText()));
  return <text content="copy this text" />;
}

describe("a mouse selection", () => {
  test("is reported on release, and the app copies it; OpenTUI itself copies nothing", async () => {
    const memory = memoryClipboard(false);
    const selections: string[] = [];
    const onSelect = (text: string) => {
      selections.push(text);
      void memory.clipboard.writeText(text, { destination: "best-available" });
    };
    const setup = await mount(<CopyOnSelect onSelect={onSelect} />, { useMouse: true });
    const osc52: string[] = [];
    setup.renderer.copyToClipboardOSC52 = (text: string) => {
      osc52.push(text);
      return true;
    };

    await step(setup, () => setup.mockMouse.drag(0, 0, 8, 0));
    await Bun.sleep(0);

    expect(selections.at(-1)).toBe("copy this");
    expect(memory.hostText()).toBe("copy this");
    expect(osc52).toEqual([]);
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("copy this");
  });

  test("works with the renderer's default mouse setting", async () => {
    const setup = await mount(<text content="copy this text" />);
    await step(setup, () => setup.mockMouse.drag(0, 0, 3, 0));
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("copy");
  });

  test("does not happen with useMouse off", async () => {
    const setup = await mount(<text content="copy this text" />, { useMouse: false });
    await step(setup, () => setup.mockMouse.drag(0, 0, 3, 0));
    expect(setup.renderer.getSelection()).toBeNull();
  });
});

describe("cut and paste in the focused field", () => {
  test("cut takes the field's selection and deletes it", async () => {
    const memory = memoryClipboard(false);
    const setup = await mount(<input focused value="hello world" />);
    await step(setup);
    const field = setup.renderer.currentFocusedEditor as InputRenderable;

    field.setSelection(0, 5);
    const text = field.getSelectedText();
    await memory.clipboard.writeText(text, { destination: "best-available" });
    field.deleteSelection();
    await step(setup);

    expect(memory.hostText()).toBe("hello");
    expect(field.value).toBe(" world");
  });

  async function clipboardText(): Promise<string> {
    const memory = memoryClipboard(false);
    await memory.clipboard.writeText("one\ntwo", { destination: "best-available" });
    return (await readText(memory.clipboard)) ?? "";
  }

  test("a paste through an input's own handling drops the newlines", async () => {
    const setup = await mount(<input focused />);
    await step(setup);
    const input = setup.renderer.currentFocusedEditor as InputRenderable;
    input.handlePaste(new PasteEvent(encoder.encode(await clipboardText())));
    expect(input.value).toBe("onetwo");
  });

  test("a paste through a textarea's own handling keeps the newlines", async () => {
    const setup = await mount(<textarea focused height={3} />);
    await step(setup);
    const textarea = setup.renderer.currentFocusedEditor as TextareaRenderable;
    textarea.handlePaste(new PasteEvent(encoder.encode(await clipboardText())));
    expect(textarea.plainText).toBe("one\ntwo");
  });

  test("ctrl+v, ctrl+x and ctrl+c are not bound by the field", async () => {
    const setup = await mount(<input focused value="abc" />, { exitOnCtrlC: false });
    await step(setup);
    const field = setup.renderer.currentFocusedEditor as InputRenderable;
    field.setSelection(0, 3);
    await step(setup, () => {
      setup.mockInput.pressKey("x", { ctrl: true });
      setup.mockInput.pressKey("v", { ctrl: true });
      setup.mockInput.pressKey("c", { ctrl: true });
    });
    expect(field.value).toBe("abc");
  });

  test("a bracketed paste from the terminal reaches the focused field with no app code", async () => {
    const setup = await mount(<input focused />);
    await step(setup);
    await step(setup, () => setup.mockInput.pasteBracketedText("pasted\ntext"));
    const field = setup.renderer.currentFocusedEditor as InputRenderable;
    expect(field.value).toBe("pastedtext");
  });
});
