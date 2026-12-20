import { COMMANDS } from "../../src/cli/commands/index.ts";
import type { CliIo } from "../../src/cli/io.ts";
import type { CommandSpec } from "../../src/cli/registry.ts";
import { type CallOutcome, runCli } from "../../src/cli/run.ts";
import { HacopaError } from "../../src/core/errors.ts";
import { projectRecord } from "../../src/service/projects.ts";

export const TEST_COMMANDS: readonly CommandSpec[] = [
  {
    name: "echo",
    summary: "print the text back",
    args: [{ name: "text", summary: "what to print" }],
    run: (call) => ({ value: { text: call.arg("text") }, text: call.arg("text") }),
  },
  {
    name: "sample create",
    summary: "create a sample",
    flags: [
      { name: "title", kind: "string", summary: "the title", required: true },
      { name: "description", kind: "string", summary: "the description", body: true },
      { name: "note", kind: "string", summary: "a note", body: true },
      { name: "status", kind: "string", value: "s", summary: "the status" },
      { name: "tag", kind: "strings", summary: "a tag" },
      { name: "top", kind: "boolean", summary: "put it first" },
    ],
    run: (call) => ({
      value: {
        title: call.string("title") ?? null,
        description: call.string("description") ?? null,
        note: call.string("note") ?? null,
        status: call.string("status") ?? null,
        tags: [...call.strings("tag")],
        top: call.boolean("top"),
      },
    }),
  },
  {
    name: "sample show",
    summary: "show a sample",
    args: [{ name: "id", summary: "the sample's id" }],
    run: (call) => ({ value: { id: call.arg("id") }, text: `ticket ${call.arg("id")}` }),
  },
  {
    name: "sample rename",
    summary: "rename a sample",
    args: [
      { name: "name", summary: "the sample" },
      { name: "new name", summary: "its new name" },
    ],
    run: (call) => ({ value: { from: call.arg("name"), to: call.arg("new name") } }),
  },
  {
    name: "sample sort",
    summary: "sort the samples",
    hidden: true,
    run: () => ({ value: { sorted: true } }),
  },
  {
    name: "context",
    summary: "print what the call was given",
    run: (call) => ({
      value: {
        cwd: call.cwd,
        home: call.env.HACOPA_HOME ?? null,
        project: call.project ?? null,
        debug: call.debug,
      },
    }),
  },
  {
    name: "where",
    summary: "print the call's project, as its database holds it",
    needsProject: true,
    run: async (call) => {
      const project = call.resolvedProject();
      const record = await projectRecord(project);
      return { value: { id: project.id, name: project.name, record }, text: project.name };
    },
  },
  {
    name: "fail",
    summary: "fail with not-found",
    run: () => {
      throw new HacopaError("not-found", "no ticket 7", { id: 7 });
    },
  },
  {
    name: "crash",
    summary: "throw an error that is not a HacopaError",
    run: () => {
      throw new Error("ZZMARKER from the content");
    },
  },
];

/** The shipped commands with the test-only ones, as `tests/cli/entry.ts` has them. */
export const ALL_COMMANDS: readonly CommandSpec[] = [...COMMANDS, ...TEST_COMMANDS];

export interface Result extends CallOutcome {
  readonly stdout: string;
  readonly stderr: string;
}

export async function run(
  argv: readonly string[],
  options: {
    stdin?: string | Uint8Array;
    commands?: readonly CommandSpec[];
    /** The data folder; the preload's by default. */
    home?: string;
    /** The working directory; a folder that does not exist by default. */
    cwd?: string;
    /** More environment variables beside `HACOPA_HOME`. */
    env?: Readonly<Record<string, string>>;
  } = {},
): Promise<Result> {
  let stdout = "";
  let stderr = "";
  let reads = 0;
  const stdin = options.stdin ?? "";
  const io: CliIo = {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
    stdin: async () => {
      reads++;
      if (reads > 1) throw new Error("stdin was read twice");
      return typeof stdin === "string" ? new TextEncoder().encode(stdin) : stdin;
    },
    cwd: options.cwd ?? "/work/here",
    env: { HACOPA_HOME: options.home ?? process.env.HACOPA_HOME, ...options.env },
    flush: async () => {},
  };
  const outcome = await runCli(argv, io, options.commands ?? TEST_COMMANDS);
  return { ...outcome, stdout, stderr };
}
