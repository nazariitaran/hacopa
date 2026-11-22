// Lists the control sequences `one-line.tsx` writes, in order, marking which come before the switch to
// the alternate screen and after the switch back. A terminal that does not understand a query can show
// its payload as text, and text written outside the alternate screen stays after the app exits.
// Usage: bun pty-startup-bytes.ts [kitty] [apple] [alt-first]
//   apple: run with Terminal.app's TERM_PROGRAM; alt-first: the app enters the alternate screen first.
import { join } from "node:path";
import { escape, runPty } from "./pty.ts";

const kittyReplies = process.argv.includes("kitty");
const apple = process.argv.includes("apple");
const altFirst = process.argv.includes("alt-first");
const run = await runPty({
  argv: ["bun", join(import.meta.dir, "one-line.tsx")],
  env: {
    ...(apple ? { TERM_PROGRAM: "Apple_Terminal", TERM_PROGRAM_VERSION: "488.9" } : {}),
    ...(altFirst ? { ALT_FIRST: "1" } : {}),
  },
  kittyReplies,
  inputs: [{ after: "hello from one-line", delay: 300, data: "\x03" }],
  timeoutMs: 10_000,
});

const out = run.output;
const enter = out.indexOf("\x1b[?1049h");
const leave = out.lastIndexOf("\x1b[?1049l");
// CSI, OSC, DCS and APC sequences; anything else between them is text.
const pattern = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[^\x1b]*\x1b\\|\x1b_[^\x1b]*\x1b\\|\x1b[@-_]/g;

function list(from: number, to: number): string[] {
  const part = out.slice(from, to);
  return [...part.matchAll(pattern)].map((m) => escape(m[0]));
}

console.log(`terminal ${kittyReplies ? "answers like a Kitty terminal" : "answers no query"}`);
console.log(`TERM_PROGRAM ${apple ? "Apple_Terminal" : (process.env.TERM_PROGRAM ?? "unset")}`);
console.log(`alternate screen entered by the app first: ${altFirst ? "yes" : "no"}`);
console.log(`exit ${run.exitCode}`);
console.log(`alternate screen entered at byte ${enter}, left at byte ${leave}`);
console.log("\nbefore the alternate screen:");
for (const s of list(0, enter)) console.log(`  ${s}`);
console.log("\nafter leaving the alternate screen:");
for (const s of list(leave, out.length)) console.log(`  ${s}`);
