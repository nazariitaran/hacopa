import { HacopaError } from "../core/errors.ts";

export type Env = Readonly<Record<string, string | undefined>>;

/** Everything a call reads from or writes to its process, so tests can run calls in-process. */
export interface CliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly stdin: () => Promise<Uint8Array>;
  readonly cwd: string;
  readonly env: Env;
  /** Resolves once everything written to stdout and stderr has left the process. */
  readonly flush: () => Promise<void>;
}

function drained(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve) => stream.write("", () => resolve()));
}

export function processIo(): CliIo {
  return {
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
    stdin: () => Bun.stdin.bytes(),
    cwd: process.cwd(),
    env: process.env,
    flush: async () => {
      await Promise.all([drained(process.stdout), drained(process.stderr)]);
    },
  };
}

const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** The body is kept exactly as sent, byte order mark and trailing newline included. */
export function decodeBody(bytes: Uint8Array): string {
  try {
    return UTF8.decode(bytes);
  } catch {
    throw new HacopaError("validation", "the body read from stdin is not valid UTF-8", {
      rule: "body-utf8",
    });
  }
}
