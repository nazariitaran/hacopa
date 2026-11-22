import { createRequire } from "node:module";

/** What a test asked of the system clipboard since the last `takeSystemClipboardCalls()`. */
const calls: string[] = [];

export function takeSystemClipboardCalls(): string[] {
  return calls.splice(0);
}

function refuse(what: string): Error {
  calls.push(what);
  return new Error(`a test asked for the system clipboard (${what}); use memoryClipboard()`);
}

const CLIPBOARD_PROGRAMS = new Set([
  "pbcopy",
  "pbpaste",
  "xclip",
  "xsel",
  "wl-copy",
  "wl-paste",
  "clip.exe",
]);

function programOf(command: unknown): string | undefined {
  const argv = Array.isArray(command)
    ? command
    : typeof command === "string"
      ? command.trim().split(/\s+/)
      : (command as { cmd?: unknown[] } | undefined)?.cmd;
  const first = argv?.[0];
  return typeof first === "string" ? first.split("/").pop() : undefined;
}

function guarded<T extends (...args: never[]) => unknown>(run: T): T {
  return ((...args: Parameters<T>) => {
    const program = programOf(args[0]);
    if (program !== undefined && CLIPBOARD_PROGRAMS.has(program)) throw refuse(program);
    return run(...args);
  }) as T;
}

/** Refuses the programs that read or write the system clipboard, in every way a test starts one. */
export function guardClipboardPrograms(): void {
  Object.assign(Bun, { spawn: guarded(Bun.spawn), spawnSync: guarded(Bun.spawnSync) });
  const childProcess = createRequire(import.meta.url)("node:child_process") as Record<
    string,
    (...args: never[]) => unknown
  >;
  for (const name of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync"]) {
    const run = childProcess[name];
    if (run !== undefined) childProcess[name] = guarded(run);
  }
}

const NATIVE_CLIPBOARD = [
  "clipboardServiceCreate",
  "clipboardReadOperationStart",
  "clipboardWriteOperationStart",
  "clipboardClearOperationStart",
] as const;

let nativeGuarded = false;

/** Refuses OpenTUI's host clipboard, which reaches the system clipboard through its native library. */
export async function guardNativeClipboard(): Promise<void> {
  if (nativeGuarded) return;
  nativeGuarded = true;
  const { resolveRenderLib } = await import("@opentui/core");
  const lib = resolveRenderLib() as unknown as Record<string, unknown>;
  for (const name of NATIVE_CLIPBOARD) {
    lib[name] = () => {
      throw refuse(name);
    };
  }
}
