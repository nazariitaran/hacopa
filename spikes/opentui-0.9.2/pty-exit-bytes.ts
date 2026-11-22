// What exit-check.tsx leaves the terminal in, per way of ending, under a pty.
// Usage: bun pty-exit-bytes.ts [results folder]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { escape, runPty } from "./pty.ts";

const here = import.meta.dir;
const out = process.argv[2] ?? join(here, "results");
mkdirSync(out, { recursive: true });

interface Case {
  name: string;
  mode: string;
  guard?: boolean;
  key?: string;
  signal?: NodeJS.Signals;
}

const cases: Case[] = [
  { name: "destroy", mode: "quit", key: "q" },
  { name: "component", mode: "component", key: "e" },
  { name: "timer", mode: "timer", key: "e" },
  { name: "promise", mode: "promise", key: "e" },
  { name: "SIGTERM", mode: "wait", signal: "SIGTERM" },
  { name: "SIGINT", mode: "wait", signal: "SIGINT" },
  { name: "SIGHUP", mode: "wait", signal: "SIGHUP" },
  { name: "component-guarded", mode: "component", guard: true, key: "e" },
  { name: "timer-guarded", mode: "timer", guard: true, key: "e" },
  { name: "promise-guarded", mode: "promise", guard: true, key: "e" },
];

// A mode the app turns on at start, and the sequence that turns it off again.
const MODES: { label: string; on: string; off: string }[] = [
  { label: "alt screen", on: "\x1b[?1049h", off: "\x1b[?1049l" },
  { label: "mouse 1000", on: "\x1b[?1000h", off: "\x1b[?1000l" },
  { label: "mouse 1002", on: "\x1b[?1002h", off: "\x1b[?1002l" },
  { label: "mouse 1003", on: "\x1b[?1003h", off: "\x1b[?1003l" },
  { label: "mouse sgr 1006", on: "\x1b[?1006h", off: "\x1b[?1006l" },
  { label: "paste 2004", on: "\x1b[?2004h", off: "\x1b[?2004l" },
  { label: "focus 1004", on: "\x1b[?1004h", off: "\x1b[?1004l" },
  { label: "graphemes 2027", on: "\x1b[?2027h", off: "\x1b[?2027l" },
  { label: "theme 2031", on: "\x1b[?2031h", off: "\x1b[?2031l" },
  { label: "cursor hidden", on: "\x1b[?25l", off: "\x1b[?25h" },
  { label: "modifyOtherKeys", on: "\x1b[>4;1m", off: "\x1b[>4;0m" },
  { label: "kitty keys", on: "\x1b[>5u", off: "\x1b[<u" },
];

// The mode is left on when its last "on" comes after its last "off".
function leftOn(output: string, on: string, off: string): boolean {
  return output.lastIndexOf(on) > output.lastIndexOf(off);
}

const log = (line = "") => console.log(line);

for (const kittyReplies of [false, true]) {
  log(`terminal: ${kittyReplies ? "answers the queries as a Kitty-protocol terminal" : "answers no query"}`);
  log("");
  for (const c of cases) {
    const marker = "exit-check";
    const run = await runPty({
      argv: ["bun", "exit-check.tsx", c.mode, ...(c.guard ? ["guard"] : [])],
      cwd: here,
      kittyReplies,
      // q comes 1.5 s after the case's own key; an app that is still running then quits on it.
      inputs: [
        ...(c.key ? [{ after: marker, delay: 300, data: c.key }] : []),
        { after: marker, delay: 1800, data: "q" },
      ],
      ...(c.signal ? { signal: { after: marker, delay: 300, name: c.signal } } : {}),
      timeoutMs: 5000,
    });
    const o = run.output;
    const enabled = MODES.filter((m) => o.includes(m.on));
    const stuck = enabled.filter((m) => leftOn(o, m.on, m.off));
    const lastFrame = o.lastIndexOf("\x1b[?2026l");
    const tail = o.slice(lastFrame < 0 ? 0 : lastFrame + "\x1b[?2026l".length);
    // Text the program printed after it restored the terminal: an error, a stack.
    const altOff = o.lastIndexOf("\x1b[?1049l");
    const printed = altOff < 0 ? "" : o.slice(altOff).replace(/\x1b(\[[0-9;?<>= $]*[A-Za-z~]|\][^\x07\x1b]*(\x07|\x1b\\)|P[^\x1b]*\x1b\\|_[^\x1b]*\x1b\\)/g, "");
    const printedRows = printed.split(/\r?\n/).filter((l) => l.trim() !== "");
    const firstPrinted = printedRows[0]?.trim() ?? "";
    const printedLines = printedRows.length;
    // What the screen showed last while the app was still up: its last frame's text.
    const shown = o
      .slice(o.lastIndexOf("\x1b[?2026h"), lastFrame < 0 ? undefined : lastFrame)
      .replace(/\x1b\[[0-9;?<>=$ ]*[A-Za-z~]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const file = `exit-${kittyReplies ? "kitty" : "plain"}-${c.name}.txt`;
    writeFileSync(join(out, file), `${escape(tail)}\n`);
    const shownAt = run.chunks.find((ch) => ch.text.includes(marker))?.t ?? 0;
    const exitAt = run.chunks.findLast((ch) => ch.text.includes("\x1b[?1049l"))?.t ?? Number.NaN;
    const ended = exitAt - shownAt < 1800 ? "by itself" : "only on the later q";
    log(`${c.name}: exit ${run.exitCode ?? "-"} signal ${run.signalCode ?? "-"}, ended ${ended}`);
    log(`  turned on: ${enabled.map((m) => m.label).join(", ")}`);
    log(`  left on:   ${stuck.length === 0 ? "none" : stuck.map((m) => m.label).join(", ")}`);
    log(`  printed after leaving the alt screen: ${printedLines} lines; first: ${JSON.stringify(firstPrinted.slice(0, 100))}`);
    log(`  last frame: ${JSON.stringify(shown.slice(0, 110))}`);
    log(`  tail: results/${file}`);
  }
  log("");
}

