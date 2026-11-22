#!/usr/bin/env bun
// Usage: bun spikes/opentui-0.9.2/key-inspector.tsx [log file] [--no-kitty]
// Shows every key, paste and raw input OpenTUI receives, and appends each one as a JSON line to the log
// file (default: key-inspector-<terminal>.jsonl in the current folder). Press q twice in a row to quit.
import { appendFileSync } from "node:fs";
import {
  CliRenderEvents,
  type CliRenderer,
  createCliRenderer,
  decodePasteBytes,
  type KeyEvent,
  type TerminalCapabilities,
} from "@opentui/core";
import { createRoot, useKeyboard, usePaste, useRenderer } from "@opentui/react";
import { useEffect, useState } from "react";

delete process.env.DEV;

const args = process.argv.slice(2);
const noKitty = args.includes("--no-kitty");
const logArg = args.find((arg) => !arg.startsWith("--"));

function terminalLabel(caps: TerminalCapabilities | null): string {
  const program = process.env.TERM_PROGRAM ?? caps?.terminal.name ?? "unknown";
  return program.replace(/[^A-Za-z0-9._-]/g, "_");
}

type Entry = Record<string, unknown> & { kind: string };

const entries: Entry[] = [];
let logFile = logArg;

function record(renderer: CliRenderer, entry: Entry): void {
  logFile ??= `key-inspector-${terminalLabel(renderer.capabilities)}.jsonl`;
  const line = { at: new Date().toISOString(), ...entry };
  appendFileSync(logFile, `${JSON.stringify(line)}\n`);
  entries.unshift(line);
  entries.length = Math.min(entries.length, 200);
}

function describeKey(key: KeyEvent): Entry {
  return {
    kind: "key",
    name: key.name,
    ctrl: key.ctrl,
    meta: key.meta,
    shift: key.shift,
    option: key.option,
    super: key.super === true,
    hyper: key.hyper === true,
    source: key.source,
    eventType: key.eventType,
    raw: key.raw,
    sequence: key.sequence,
  };
}

function modifiers(entry: Entry): string {
  return ["ctrl", "meta", "option", "shift", "super", "hyper"]
    .filter((name) => entry[name] === true)
    .join("+");
}

function line(entry: Entry): string {
  if (entry.kind === "key") {
    const mods = modifiers(entry);
    return `key   ${String(entry.name).padEnd(10)} ${mods.padEnd(22)} ${String(entry.source).padEnd(5)} ${String(entry.eventType).padEnd(7)} raw=${JSON.stringify(entry.raw)}`;
  }
  if (entry.kind === "paste") return `paste ${JSON.stringify(entry.text)}`;
  if (entry.kind === "raw") return `raw   ${JSON.stringify(entry.sequence)}`;
  return entry.kind;
}

function Inspector() {
  const renderer = useRenderer();
  const [, setTick] = useState(0);
  const [caps, setCaps] = useState<TerminalCapabilities | null>(renderer.capabilities);
  const [lastQ, setLastQ] = useState(false);

  useEffect(() => {
    const onCaps = () => setCaps(renderer.capabilities);
    renderer.on(CliRenderEvents.CAPABILITIES, onCaps);
    const onRaw = (sequence: string): boolean => {
      record(renderer, { kind: "raw", sequence });
      setTick((n) => n + 1);
      return false;
    };
    renderer.prependInputHandler(onRaw);
    return () => {
      renderer.off(CliRenderEvents.CAPABILITIES, onCaps);
      renderer.removeInputHandler(onRaw);
    };
  }, [renderer]);

  useKeyboard(
    (key) => {
      const entry = describeKey(key);
      record(renderer, entry);
      setTick((n) => n + 1);
      if (key.eventType !== "press") return;
      const plainQ = key.name === "q" && !key.ctrl && !key.meta && !key.super && !key.shift;
      if (plainQ && lastQ) {
        renderer.destroy();
        return;
      }
      setLastQ(plainQ);
    },
    { release: true },
  );

  usePaste((event) => {
    record(renderer, { kind: "paste", text: decodePasteBytes(event.bytes) });
    setTick((n) => n + 1);
  });

  const terminal = caps?.terminal;
  const header = [
    `OpenTUI key inspector. Press q twice to quit. Log: ${logFile ?? "(created on the first event)"}`,
    `TERM_PROGRAM=${process.env.TERM_PROGRAM ?? "-"} ${process.env.TERM_PROGRAM_VERSION ?? ""}  TERM=${process.env.TERM ?? "-"}  TMUX=${process.env.TMUX ? "yes" : "no"}`,
    `detected terminal: ${terminal ? `${terminal.name} ${terminal.version} (xtversion: ${terminal.from_xtversion})` : "-"}  multiplexer: ${caps?.multiplexer ?? "-"}`,
    `kitty keyboard: requested=${!noKitty} enabled=${renderer.useKittyKeyboard} reported by terminal=${caps?.kitty_keyboard ?? "-"} flags=${(caps as { kittyKeyboardFlags?: number } | null)?.kittyKeyboardFlags ?? "-"}`,
    "",
  ];
  const rows = Math.max(1, renderer.height - header.length);
  return (
    <box flexDirection="column">
      {header.map((text, index) => (
        <text key={`h${index}`} content={text} />
      ))}
      {entries.slice(0, rows).map((entry, index) => (
        <text key={`e${entries.length - index}`} content={line(entry)} />
      ))}
    </box>
  );
}

const renderer = await createCliRenderer({
  exitOnCtrlC: false,
  useMouse: false,
  ...(noKitty ? { useKittyKeyboard: null } : {}),
});
renderer.on(CliRenderEvents.DESTROY, () => {
  // The renderer's console capture would swallow console.log here.
  if (logFile !== undefined) process.stderr.write(`key log: ${logFile}\n`);
  process.exit(0);
});
const startup: Entry = {
  kind: "start",
  kittyRequested: !noKitty,
  kittyEnabled: renderer.useKittyKeyboard,
  termProgram: process.env.TERM_PROGRAM ?? null,
  termProgramVersion: process.env.TERM_PROGRAM_VERSION ?? null,
  term: process.env.TERM ?? null,
  tmux: Boolean(process.env.TMUX),
  capabilities: renderer.capabilities,
};
record(renderer, startup);
renderer.on(CliRenderEvents.CAPABILITIES, () =>
  record(renderer, { kind: "capabilities", capabilities: renderer.capabilities }),
);
createRoot(renderer).render(<Inspector />);
