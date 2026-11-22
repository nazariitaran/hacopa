// How many bytes `one-line.tsx` writes after each way of asking for a repaint: `requestRender()` (key x),
// `resize()` to the current size (f), `suspend()` then `resume()` (s), and `resize()` one row smaller and
// back (g). A full repaint rewrites every cell, which repairs a screen the terminal cleared behind the app.
import { join } from "node:path";
import { runPty } from "./pty.ts";

const marker = "hello from one-line";
async function bytesAfter(key: string): Promise<number> {
  const run = await runPty({
    argv: ["bun", join(import.meta.dir, "one-line.tsx")],
    inputs: [
      { after: marker, delay: 300, data: key },
      { after: marker, delay: 800, data: "\x03" },
    ],
    timeoutMs: 10_000,
  });
  const t0 = run.chunks.find((c) => c.text.includes(marker))?.t ?? 0;
  const keyAt = t0 + 300;
  const quitAt = t0 + 800;
  return run.chunks
    .filter((c) => c.t > keyAt && c.t < quitAt)
    .reduce((sum, c) => sum + Buffer.byteLength(c.text), 0);
}

const first = await runPty({
  argv: ["bun", join(import.meta.dir, "one-line.tsx")],
  inputs: [{ after: marker, delay: 300, data: "\x03" }],
  timeoutMs: 10_000,
});
const firstFrame = first.output.slice(first.output.lastIndexOf("\x1b[?1049h"));
console.log(`first frame and set-up, bytes: ${Buffer.byteLength(firstFrame)}`);
console.log(`after requestRender(), bytes: ${await bytesAfter("x")}`);
console.log(`after resize() to the current size, bytes: ${await bytesAfter("f")}`);
console.log(`after suspend() and resume(), bytes: ${await bytesAfter("s")}`);
console.log(`after resize() one row smaller and back, bytes: ${await bytesAfter("g")}`);
