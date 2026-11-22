// Runs a program under a pseudo-terminal (Bun.Terminal) and records every byte it writes, with times.

export interface Chunk {
  t: number;
  text: string;
}

export interface PtyRun {
  chunks: Chunk[];
  output: string;
  exitCode: number | null;
  signalCode: string | null;
  spawnedAt: number;
}

export interface PtyOptions {
  argv: string[];
  env?: Record<string, string | undefined>;
  cols?: number;
  rows?: number;
  // Answer the Kitty keyboard and device-attribute queries the way a Kitty-protocol terminal does.
  // Cursor-position queries stay unanswered: a fixed reply would mislead the width probe.
  kittyReplies?: boolean;
  // Bytes to send, at a time after spawn or when the output first contains a marker.
  inputs?: { at?: number; after?: string; delay?: number; data: string }[];
  // A signal to send at a time after spawn or after a marker.
  signal?: { at?: number; after?: string; delay?: number; name: NodeJS.Signals };
  timeoutMs?: number;
  cwd?: string;
}

const KITTY_REPLIES: [string, string][] = [
  ["\x1b[?u", "\x1b[?0u"],
  ["\x1b[c", "\x1b[?62;22;52c"],
  ["\x1b[14t", "\x1b[4;480;800t"],
];

export async function runPty(options: PtyOptions): Promise<PtyRun> {
  const chunks: Chunk[] = [];
  const decoder = new TextDecoder();
  let output = "";
  const timers: ReturnType<typeof setTimeout>[] = [];
  const waiting: { marker: string; delay: number; fire: () => void }[] = [];
  let spawnedAt = 0;
  const answered = KITTY_REPLIES.map(() => 0);

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...process.env, ...options.env })) {
    if (v !== undefined) env[k] = v;
  }
  delete env.DEV;

  const terminal = await openTerminal({
    cols: options.cols ?? 80,
    rows: options.rows ?? 24,
    data(term, data) {
      const text = decoder.decode(data, { stream: true });
      chunks.push({ t: performance.now() - spawnedAt, text });
      output += text;
      if (options.kittyReplies) {
        KITTY_REPLIES.forEach(([query, reply], q) => {
          for (;;) {
            const i = output.indexOf(query, answered[q]);
            if (i < 0) break;
            term.write(reply);
            answered[q] = i + query.length;
          }
        });
      }
      for (let i = waiting.length - 1; i >= 0; i--) {
        const w = waiting[i]!;
        if (output.includes(w.marker)) {
          waiting.splice(i, 1);
          timers.push(setTimeout(w.fire, w.delay));
        }
      }
    },
  });

  spawnedAt = performance.now();
  const proc = Bun.spawn(options.argv, { terminal, env, cwd: options.cwd });

  const schedule = (at: number | undefined, after: string | undefined, delay: number, fire: () => void) => {
    if (after !== undefined) waiting.push({ marker: after, delay, fire });
    else timers.push(setTimeout(fire, at ?? 0));
  };
  for (const input of options.inputs ?? []) {
    schedule(input.at, input.after, input.delay ?? 0, () => terminal.write(input.data));
  }
  if (options.signal) {
    const s = options.signal;
    schedule(s.at, s.after, s.delay ?? 0, () => proc.kill(s.name));
  }
  const killer = setTimeout(() => proc.kill("SIGKILL"), options.timeoutMs ?? 10_000);

  await proc.exited;
  clearTimeout(killer);
  for (const t of timers) clearTimeout(t);
  await Bun.sleep(50);
  terminal.close();
  return { chunks, output, exitCode: proc.exitCode, signalCode: proc.signalCode === null ? null : String(proc.signalCode), spawnedAt };
}

// Opening a pty fails now and then on macOS ("Failed to open PTY"); a retry gets one.
async function openTerminal(options: Bun.TerminalOptions): Promise<Bun.Terminal> {
  for (let attempt = 1; ; attempt++) {
    try {
      return new Bun.Terminal(options);
    } catch (error) {
      if (attempt >= 20) throw error;
      await Bun.sleep(250);
    }
  }
}

export function escape(text: string): string {
  return JSON.stringify(text)
    .slice(1, -1)
    .replace(/\\u001b/g, "\\e")
    .replace(/\\u0007/g, "\\a");
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
