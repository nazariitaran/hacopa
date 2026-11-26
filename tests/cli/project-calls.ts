// Helpers for tests that run the shipped commands against a project of their own.

import { Database } from "bun:sqlite";
import { expect } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS } from "../../src/cli/commands.ts";
import { type ErrorCode, exitCodeOf } from "../../src/core/errors.ts";
import type { ProjectHandle } from "../../src/service/handle.ts";
import { openProject, resolveProject } from "../../src/service/projects.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { freshHome, registryOf, workFolder } from "../workspace.ts";
import { type Result, run as runWith } from "./harness.ts";

export interface Place {
  readonly home: string;
  readonly cwd: string;
}

export function run(argv: readonly string[], place: Place, stdin?: string | Uint8Array) {
  return runWith(argv, { ...place, commands: COMMANDS, ...(stdin === undefined ? {} : { stdin }) });
}

export async function newProject(): Promise<Place> {
  const place = { home: freshHome(), cwd: workFolder() };
  const result = await run(["init", "--name", "demo"], place);
  if (result.exitCode !== 0) throw new Error(result.stderr);
  return place;
}

/** Runs `use` on the place's project through the service, for what no command writes yet. */
export async function withHandle(place: Place, use: (project: ProjectHandle) => Promise<void>) {
  const env = { HACOPA_HOME: place.home };
  const project = await openProject(resolveProject({ cwd: place.cwd, env }), env);
  try {
    await use(project);
  } finally {
    await project.close();
  }
}

/** A place in the same data folder whose working directory opens no project. */
export function noProject(place: Place): Place {
  return { home: place.home, cwd: workFolder() };
}

/** A new project whose database is stamped by a newer hacopa. */
export async function newerSchemaProject(): Promise<Place> {
  const place = await newProject();
  const db = databaseOf(place.home);
  db.run("PRAGMA user_version = 99");
  db.close();
  return place;
}

function databasePathOf(home: string): string {
  const [project] = registryOf(home).projects;
  if (project === undefined) throw new Error("no project");
  return projectDatabasePath(project.id, { HACOPA_HOME: home });
}

export function databaseOf(home: string): Database {
  return new Database(databasePathOf(home));
}

/** The project's database file and its write-ahead log. */
export function databaseHash(home: string): string {
  const path = databasePathOf(home);
  const hasher = new Bun.CryptoHasher("sha256");
  for (const file of [path, `${path}-wal`]) {
    hasher.update(file);
    if (existsSync(file)) hasher.update(readFileSync(file));
  }
  return hasher.digest("hex");
}

/** One JSON document: a single line that parses. */
export function oneDocument(text: string): unknown {
  expect(text).toEndWith("\n");
  expect(text.indexOf("\n")).toBe(text.length - 1);
  return JSON.parse(text);
}

export function ok(result: Result): unknown {
  expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({ exitCode: 0, stderr: "" });
  return oneDocument(result.stdout);
}

export const ISO = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;

/** Times and etags change on every run, so snapshots hold placeholders. */
export function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => {
      if ((key === "created" || key === "updated") && typeof field === "string") {
        expect(field).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
        return [key, "<time>"];
      }
      if (key === "etag" && typeof field === "string") {
        expect(field).toMatch(/^[A-Za-z0-9]{6}$/);
        return [key, "<etag>"];
      }
      return [key, stable(field)];
    }),
  );
}

export function stableText(text: string): string {
  return text.replace(ISO, "<time>").replace(/^etag {6}[A-Za-z0-9]{6}$/gm, "etag      <etag>");
}

/** One row of an error table: a call that fails, and what its error must say. */
export interface ErrorRow<P extends string = never> {
  readonly name: string;
  readonly argv: (etag: string) => string[];
  readonly code: string;
  readonly rule?: string;
  /** The argument `details.argument` names. */
  readonly argument?: string;
  /** The flag `details.flag` names. */
  readonly flag?: string;
  readonly stdin?: string | Uint8Array;
  /** Which place the row runs against; the table's project when absent. */
  readonly place?: P;
}

/**
 * Runs the row with and without `--json`: the exit code, empty stdout, and one error document on
 * stderr, or one `hacopa:` line.
 */
export async function expectErrorRow(
  row: ErrorRow<string>,
  place: Place,
  etag = "AAAAAA",
): Promise<void> {
  const exit = row.code === "usage" ? 2 : 1;
  const result = await run(["--json", ...row.argv(etag)], place, row.stdin);
  expect({ exitCode: result.exitCode, stdout: result.stdout }).toEqual({
    exitCode: exit,
    stdout: "",
  });
  const { error } = oneDocument(result.stderr) as {
    error: {
      code: string;
      message: string;
      details: { rule?: string; argument?: string; flag?: string };
    };
  };
  expect(error.code).toBe(row.code);
  if (row.rule !== undefined) expect(error.details.rule).toBe(row.rule);
  if (row.argument !== undefined) expect(error.details.argument).toBe(row.argument);
  if (row.flag !== undefined) expect(error.details.flag).toBe(row.flag);
  const human = await run(row.argv(etag), place, row.stdin);
  expect(human.exitCode).toBe(exit);
  expect(human.stdout).toBe("");
  expect(human.stderr).toMatch(/^hacopa: [^\n]+\n$/);
}

/**
 * Runs the call and checks how it ended: `null` is success, else the error code it failed with. With
 * `--json` the code is read from the error document; `--debug` mirrors log lines around it.
 */
export async function expectOutcome(
  argv: readonly string[],
  code: ErrorCode | null,
  place: Place,
  stdin?: string,
): Promise<void> {
  const result = await run(argv, place, stdin);
  const failure = code === null ? undefined : code;
  const reported = argv.includes("--json")
    ? result.stderr
        .split("\n")
        .filter((line) => line.startsWith('{"error":'))
        .map((line) => (JSON.parse(line) as { error: { code: string } }).error.code)
    : [];
  expect({ argv, exitCode: result.exitCode, code: reported[0] }).toEqual({
    argv,
    exitCode: failure === undefined ? 0 : exitCodeOf(failure),
    code: argv.includes("--json") ? failure : undefined,
  });
}

/** Every log line written in the data folder, joined. */
export function loggedText(home: string): string {
  const folder = join(home, "logs");
  return readdirSync(folder)
    .map((name) => readFileSync(join(folder, name), "utf8"))
    .join("");
}
