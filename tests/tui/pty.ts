// Runs a program under a pseudo-terminal (Bun.Terminal) and records every byte it writes, with times.

export interface Chunk {
  /** Milliseconds since spawn. */
  t: number;
  text: string;
}

export interface PtySession {
  pid: number;
  write(data: string): void;
  kill(signal: NodeJS.Signals): void;
  /** Gives the terminal a new size, which the program hears as SIGWINCH. */
  resize(cols: number, rows: number): void;
  /** How much output has arrived so far, to cut the output at the moment of an action. */
  outputLength(): number;
}

export interface PtyRun {
  chunks: Chunk[];
  output: string;
  exitCode: number | null;
  signalCode: string | null;
}

export interface PtyOptions {
  argv: string[];
  /** The whole environment of the child; nothing is inherited. */
  env: Record<string, string>;
  cwd: string;
  cols?: number;
  rows?: number;
  /**
   * Answer the Kitty keyboard and device-attribute queries the way a Kitty-protocol terminal does;
   * without the replies OpenTUI never pushes the Kitty protocol. Cursor-position queries stay
   * unanswered: a fixed reply would mislead the width probe.
   */
  kittyReplies?: boolean;
  /** Each runs once, `delay` ms after the output first contains every text in `after`. */
  actions?: {
    after: string | readonly string[];
    delay?: number;
    run: (session: PtySession) => unknown;
  }[];
  timeoutMs?: number;
}

const KITTY_REPLIES: [query: string, reply: string][] = [
  ["\x1b[?u", "\x1b[?0u"],
  ["\x1b[c", "\x1b[?62;22;52c"],
  ["\x1b[14t", "\x1b[4;480;800t"],
];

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

export async function runPty(options: PtyOptions): Promise<PtyRun> {
  const chunks: Chunk[] = [];
  const decoder = new TextDecoder();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const waiting = [...(options.actions ?? [])];
  const answered = KITTY_REPLIES.map(() => 0);
  let output = "";
  let spawnedAt = 0;
  let session: PtySession | undefined;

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
            const at = output.indexOf(query, answered[q]);
            if (at < 0) break;
            term.write(reply);
            answered[q] = at + query.length;
          }
        });
      }
      for (let i = waiting.length - 1; i >= 0; i--) {
        const action = waiting[i];
        const after = typeof action?.after === "string" ? [action.after] : (action?.after ?? []);
        if (action === undefined || !after.every((text) => output.includes(text))) continue;
        waiting.splice(i, 1);
        timers.push(
          setTimeout(() => {
            if (session !== undefined) void action.run(session);
          }, action.delay ?? 0),
        );
      }
    },
  });

  try {
    spawnedAt = performance.now();
    const proc = Bun.spawn(options.argv, { terminal, env: options.env, cwd: options.cwd });
    session = {
      pid: proc.pid,
      write: (data) => terminal.write(data),
      kill: (signal) => proc.kill(signal),
      resize(cols, rows) {
        terminal.resize(cols, rows);
        // A resize of a Bun.Terminal does not signal the child; a terminal would send SIGWINCH.
        proc.kill("SIGWINCH");
      },
      outputLength: () => output.length,
    };
    timers.push(setTimeout(() => proc.kill("SIGKILL"), options.timeoutMs ?? 10_000));
    await proc.exited;
    // The last bytes can still be on their way from the pty.
    await Bun.sleep(50);
    return {
      chunks,
      output,
      exitCode: proc.exitCode,
      signalCode: proc.signalCode === null ? null : String(proc.signalCode),
    };
  } finally {
    for (const timer of timers) clearTimeout(timer);
    terminal.close();
  }
}

/**
 * Resolves once the output has grown past `from` (when given) and then stayed the same for
 * `quietMs`; rejects after `timeoutMs`.
 */
export async function untilQuiet(
  session: PtySession,
  options: { from?: number; quietMs?: number; timeoutMs?: number } = {},
): Promise<void> {
  const { from = -1, quietMs = 100, timeoutMs = 5_000 } = options;
  const started = performance.now();
  let length = session.outputLength();
  let since = performance.now();
  for (;;) {
    await Bun.sleep(10);
    const now = performance.now();
    if (now - started > timeoutMs) throw new Error("the output did not settle");
    const next = session.outputLength();
    if (next !== length) {
      length = next;
      since = now;
    } else if (length > from && now - since >= quietMs) {
      return;
    }
  }
}

/** When the output first held `text`, in ms since spawn; NaN if it never did. */
export function timeOf(run: PtyRun, text: string): number {
  let output = "";
  for (const chunk of run.chunks) {
    output += chunk.text;
    if (output.includes(text)) return chunk.t;
  }
  return Number.NaN;
}

// CSI, OSC, DCS and APC sequences, then any other escape.
const SEQUENCE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: it matches terminal control sequences.
  /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[^\x1b]*\x1b\\|\x1b_[^\x1b]*\x1b\\|\x1b[@-_]/g;

export function sequences(text: string): string[] {
  return [...text.matchAll(SEQUENCE)].map((match) => match[0]);
}

/**
 * The cells a stretch of output writes, as `row,column` from 1, on a terminal `cols` wide: it follows
 * cursor positioning and printed characters, each one cell wide, and ignores every other sequence.
 */
export function cellsWritten(text: string, cols: number): Map<string, string> {
  const cells = new Map<string, string>();
  let row = 1;
  let col = 1;
  const print = (plain: string) => {
    for (const char of plain) {
      if (char === "\r") col = 1;
      else if (char === "\n") row++;
      else if (char >= " ") {
        cells.set(`${row},${col}`, char);
        col = Math.min(col + 1, cols);
      }
    }
  };
  let last = 0;
  for (const match of text.matchAll(SEQUENCE)) {
    print(text.slice(last, match.index));
    last = match.index + match[0].length;
    const position = /^\[(\d*)(?:;(\d*))?([HG])$/.exec(match[0].slice(1));
    if (position?.[3] === "H") {
      row = Number(position[1] || 1);
      col = Number(position[2] || 1);
    } else if (position?.[3] === "G") {
      col = Number(position[1] || 1);
    }
  }
  print(text.slice(last));
  return cells;
}

/** A foreground after an SGR parameter list, from the one before it; `null` is the default. */
function foregroundAfter(params: string, current: string | null): string | null {
  const parts = params === "" ? ["0"] : params.split(";");
  let fg = current;
  for (let i = 0; i < parts.length; i++) {
    const code = Number(parts[i]);
    if (code === 0 || code === 39) fg = null;
    else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) fg = `ansi ${code}`;
    else if (code === 38 && parts[i + 1] === "2") {
      fg = parts.slice(i + 2, i + 5).join(";");
      i += 4;
    } else if (code === 38 && parts[i + 1] === "5") {
      fg = `palette ${parts[i + 2]}`;
      i += 2;
    } else if (code === 48) {
      i += parts[i + 1] === "2" ? 4 : 2;
    }
  }
  return fg;
}

/** The text the output prints, each run with the foreground that SGR sequences left active. */
export function textByForeground(output: string): { fg: string | null; text: string }[] {
  const runs: { fg: string | null; text: string }[] = [];
  let fg: string | null = null;
  let at = 0;
  for (const match of output.matchAll(SEQUENCE)) {
    const text = output.slice(at, match.index);
    if (text !== "") runs.push({ fg, text });
    const params = match[0].slice(2, -1);
    if (match[0].startsWith("\x1b[") && match[0].endsWith("m") && /^[\d;]*$/.test(params)) {
      fg = foregroundAfter(params, fg);
    }
    at = match.index + match[0].length;
  }
  if (at < output.length) runs.push({ fg, text: output.slice(at) });
  return runs;
}

export function stripSequences(text: string): string {
  return text.replace(SEQUENCE, "");
}

export function visible(text: string): string {
  return JSON.stringify(text)
    .slice(1, -1)
    .replace(/\\u001b/g, "\\e")
    .replace(/\\u0007/g, "\\a");
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? Number.NaN;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? Number.NaN) + upper) / 2;
}
