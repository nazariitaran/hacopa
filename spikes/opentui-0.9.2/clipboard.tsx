#!/usr/bin/env bun
// Usage: bun spikes/opentui-0.9.2/clipboard.tsx
// Select text with the mouse: on release it is copied through OpenTUI's clipboard service
// (best-available: the system clipboard locally, OSC 52 over SSH) and the result is shown.
// ctrl+v or cmd+v pastes the clipboard into the field through the field's own paste handling.
// ctrl+q quits. This script writes to the real system clipboard.
import {
  type ClipboardWriteResult,
  createCliRenderer,
  createClipboard,
  createHostClipboard,
  createRendererClipboardAdapter,
  type InputRenderable,
  type KeyEvent,
  PasteEvent,
  type Selection,
} from "@opentui/core";
import { createRoot, useKeyboard, useRenderer, useSelectionHandler } from "@opentui/react";
import { useState } from "react";

delete process.env.DEV;

const renderer = await createCliRenderer({ exitOnCtrlC: false, useMouse: true });
const clipboard = createClipboard({
  host: createHostClipboard(),
  terminal: createRendererClipboardAdapter(renderer),
});

function describeWrite(result: ClipboardWriteResult): string {
  const host = result.host.status;
  const { status, capability } = result.terminal;
  return `host=${host} terminal=${status} (osc52 ${capability})`;
}

function App() {
  const r = useRenderer();
  const [copied, setCopied] = useState("nothing yet");
  const [pasted, setPasted] = useState("nothing yet");
  const [lastKey, setLastKey] = useState("");

  useSelectionHandler((selection: Selection) => {
    const text = selection.getSelectedText();
    if (text === "") return;
    clipboard
      .writeText(text, { destination: "best-available" })
      .then((result) => setCopied(`${JSON.stringify(text)}  ${describeWrite(result)}`))
      .catch((error: unknown) => setCopied(`failed: ${String(error)}`));
  });

  useKeyboard((key: KeyEvent) => {
    const mods = [key.ctrl && "ctrl", key.meta && "meta", key.super && "super", key.shift && "shift"];
    setLastKey(`${mods.filter(Boolean).join("+")}${mods.some(Boolean) ? "+" : ""}${key.name}`);
    if (key.ctrl && key.name === "q") {
      r.destroy();
      return;
    }
    if (key.name === "v" && (key.ctrl || key.super)) {
      key.preventDefault();
      const field = r.currentFocusedEditor as InputRenderable | null;
      clipboard
        .read({ preferredTypes: ["text/plain"] })
        .then((result) => {
          if (result.status !== "read") {
            setPasted(`read status ${result.status}`);
            return;
          }
          field?.handlePaste(new PasteEvent(result.representation.bytes));
          setPasted(`${result.representation.bytes.length} bytes, ${result.representation.mimeType}`);
        })
        .catch((error: unknown) => setPasted(`failed: ${String(error)}`));
    }
  });

  const caps = r.capabilities;
  return (
    <box flexDirection="column" padding={1} gap={1}>
      <text content="Clipboard check. Select text below with the mouse; paste into the field with ctrl+v or cmd+v; ctrl+q quits." />
      <box flexDirection="column" border title="select from here">
        <text content="The quick brown fox jumps over the lazy dog." />
        <text content={"Second line: 日本語 and cafe\u0301, for wide and combining characters."} />
      </box>
      <box border title="paste here" height={3}>
        <input focused placeholder="focused field" />
      </box>
      <text content={`copied: ${copied}`} />
      <text content={`pasted: ${pasted}`} />
      <text content={`last key: ${lastKey}`} />
      <text
        content={`terminal: ${caps?.terminal.name ?? "?"} ${caps?.terminal.version ?? ""}  remote=${caps?.remote ?? "?"}  osc52=${caps?.osc52_support ?? "?"}`}
      />
    </box>
  );
}

renderer.on("destroy", () => {
  void clipboard.dispose().finally(() => process.exit(0));
});
createRoot(renderer).render(<App />);
