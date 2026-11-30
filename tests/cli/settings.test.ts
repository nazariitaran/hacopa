import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CommandSpec } from "../../src/cli/registry.ts";
import { PROJECT_SETTING_KEYS, USER_SETTING_KEYS } from "../../src/core/settings.ts";
import { THEME_NAMES } from "../../src/core/themes/registry.ts";
import { commandName, logFileName } from "../../src/log/logger.ts";
import { freshHome, projectFolders, registryOf, workFolder } from "../workspace.ts";
import { ALL_COMMANDS, run as runWith } from "./harness.ts";

const CRASH_ENTRY = join(import.meta.dir, "crash-entry.ts");

const probe: CommandSpec = {
  name: "probe",
  summary: "write a debug line",
  run: (call) => {
    call.log.debug("test.probe", { command: commandName("probe") });
    return { value: {} };
  },
};

const commands = [...ALL_COMMANDS, probe];

interface Place {
  readonly home: string;
  readonly cwd: string;
  readonly id: string;
}

function run(argv: readonly string[], place: { home: string; cwd?: string }) {
  return runWith(argv, { home: place.home, cwd: place.cwd ?? workFolder(), commands });
}

/** A data folder with one project, `demo`, opened by `cwd`. */
async function withProject(name = "demo"): Promise<Place> {
  const home = freshHome();
  const cwd = workFolder();
  const created = await run(["init", "--json", "--name", name], { home, cwd });
  expect(created.exitCode).toBe(0);
  return { home, cwd, id: JSON.parse(created.stdout).id };
}

/** The call's exit code and its JSON document from stdout or stderr. */
async function call(place: { home: string; cwd?: string }, ...argv: string[]) {
  const result = await run([...argv, "--json"], place);
  return {
    exitCode: result.exitCode,
    ...(result.stdout === "" ? {} : { stdout: JSON.parse(result.stdout) }),
    ...(result.stderr === "" ? {} : { stderr: JSON.parse(result.stderr) }),
  };
}

function errorOf(result: { stderr: string }) {
  return JSON.parse(result.stderr).error as {
    code: string;
    message: string;
    details: Record<string, unknown>;
  };
}

function setting(scope: string, key: string, value: unknown, isDefault: boolean) {
  return { scope, key, value, isDefault };
}

const USER_DEFAULTS = [
  setting("user", "theme", "dark", true),
  setting("user", "icons", "unicode", true),
  setting("user", "keyBindings", {}, true),
  setting("user", "editingKeys", "platform", true),
  setting("user", "name", null, true),
  setting("user", "logLevel", "info", true),
  setting("user", "agentIntegration", false, true),
];

const PROJECT_DEFAULTS = [
  setting("project", "name", "demo", false),
  setting("project", "startupPage", "board", true),
  setting("project", "theme", null, true),
];

async function projectSettings(place: Place): Promise<unknown> {
  return (await call(place, "settings", "list", "--scope", "project")).stdout;
}

function logEvents(home: string): string[] {
  const path = join(home, "logs", logFileName(new Date()));
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line).event);
}

describe("settings list --json", () => {
  test("without --scope: the user settings, then the project's, defaults marked", async () => {
    const place = await withProject();
    expect(await call(place, "settings", "list")).toEqual({
      exitCode: 0,
      stdout: [...USER_DEFAULTS, ...PROJECT_DEFAULTS],
    });
  });

  test("--scope user needs no project", async () => {
    const place = await withProject();
    const elsewhere = { home: place.home, cwd: workFolder() };
    expect(await call(elsewhere, "settings", "list", "--scope", "user")).toEqual({
      exitCode: 0,
      stdout: USER_DEFAULTS,
    });
  });

  test("--scope project after changes", async () => {
    const place = await withProject();
    await run(["settings", "set", "startupPage", "docs"], place);
    await run(["settings", "set", "theme", "light", "--scope", "project"], place);
    expect(await projectSettings(place)).toEqual([
      setting("project", "name", "demo", false),
      setting("project", "startupPage", "docs", false),
      setting("project", "theme", "light", false),
    ]);
  });

  test("without --scope in a folder with no project fails with no-project", async () => {
    const place = await withProject();
    const result = await call({ home: place.home, cwd: workFolder() }, "settings", "list");
    expect(result).toMatchObject({
      exitCode: 1,
      stderr: { error: { code: "no-project", details: { projects: ["demo"] } } },
    });
  });

  test("an unknown scope fails with validation", async () => {
    const place = await withProject();
    expect(await call(place, "settings", "list", "--scope", "all")).toMatchObject({
      exitCode: 1,
      stderr: {
        error: {
          code: "validation",
          details: { rule: "settings-scope", scopes: ["user", "project"] },
        },
      },
    });
  });
});

describe("settings get --json", () => {
  test("a user setting, its scope taken from the key", async () => {
    const place = await withProject();
    expect(await call(place, "settings", "get", "logLevel")).toEqual({
      exitCode: 0,
      stdout: setting("user", "logLevel", "info", true),
    });
  });

  test("a project setting, its scope taken from the key", async () => {
    const place = await withProject();
    expect(await call(place, "settings", "get", "startupPage")).toEqual({
      exitCode: 0,
      stdout: setting("project", "startupPage", "board", true),
    });
  });

  test("a key both scopes have, with --scope", async () => {
    const place = await withProject();
    expect((await call(place, "settings", "get", "name", "--scope", "user")).stdout).toEqual(
      setting("user", "name", null, true),
    );
    expect((await call(place, "settings", "get", "theme", "--scope", "project")).stdout).toEqual(
      setting("project", "theme", null, true),
    );
  });

  test("a key both scopes have, without --scope, fails with usage", async () => {
    const place = await withProject();
    expect(await call(place, "settings", "get", "theme")).toMatchObject({
      exitCode: 2,
      stderr: { error: { code: "usage", details: { key: "theme", scopes: ["user", "project"] } } },
    });
  });

  test("an unknown key fails with not-found", async () => {
    const place = await withProject();
    expect(await call(place, "settings", "get", "view")).toMatchObject({
      exitCode: 1,
      stderr: {
        error: {
          code: "not-found",
          details: {
            key: "view",
            keys: { user: USER_SETTING_KEYS, project: PROJECT_SETTING_KEYS },
          },
        },
      },
    });
  });

  test("a key that the scope does not have fails with not-found", async () => {
    const place = await withProject();
    expect(await call(place, "settings", "get", "startupPage", "--scope", "user")).toMatchObject({
      exitCode: 1,
      stderr: {
        error: {
          code: "not-found",
          details: { key: "startupPage", scope: "user", keys: USER_SETTING_KEYS },
        },
      },
    });
  });
});

describe("settings set --json", () => {
  test("each user setting prints the setting after the change", async () => {
    const place = await withProject();
    for (const [key, value, shown] of [
      ["theme", "light", "light"],
      ["icons", "nerd-font", "nerd-font"],
      [
        "keyBindings",
        '{"app.quit":["ctrl+q"],"app.refresh":["ctrl+r","f5"]}',
        { "app.quit": ["ctrl+q"], "app.refresh": ["ctrl+r", "f5"] },
      ],
      ["editingKeys", "pc", "pc"],
      ["name", "Ada", "Ada"],
      ["logLevel", "warn", "warn"],
      ["agentIntegration", "true", true],
    ] as const) {
      expect(await call(place, "settings", "set", key, value, "--scope", "user")).toEqual({
        exitCode: 0,
        stdout: setting("user", key, shown, false),
      });
    }
    expect(JSON.parse(readFileSync(join(place.home, "settings.json"), "utf8"))).toEqual({
      theme: "light",
      icons: "nerd-font",
      keyBindings: { "app.quit": ["ctrl+q"], "app.refresh": ["ctrl+r", "f5"] },
      editingKeys: "pc",
      name: "Ada",
      logLevel: "warn",
      agentIntegration: true,
    });
  });

  test("an empty value puts a user setting back to its default and removes its key", async () => {
    const place = await withProject();
    await run(["settings", "set", "name", "Ada", "--scope", "user"], place);
    await run(["settings", "set", "logLevel", "warn"], place);
    expect((await call(place, "settings", "set", "name", "", "--scope", "user")).stdout).toEqual(
      setting("user", "name", null, true),
    );
    expect((await call(place, "settings", "set", "logLevel", "")).stdout).toEqual(
      setting("user", "logLevel", "info", true),
    );
    expect(readFileSync(join(place.home, "settings.json"), "utf8")).toBe("{}\n");
  });

  test("each project setting prints the setting after the change", async () => {
    const place = await withProject();
    expect((await call(place, "settings", "set", "startupPage", "docs")).stdout).toEqual(
      setting("project", "startupPage", "docs", false),
    );
    expect(
      (await call(place, "settings", "set", "theme", "light", "--scope", "project")).stdout,
    ).toEqual(setting("project", "theme", "light", false));
    expect(
      (await call(place, "settings", "set", "name", "renamed", "--scope", "project")).stdout,
    ).toEqual(setting("project", "name", "renamed", false));
  });

  test("an empty value removes the project's theme and startup page", async () => {
    const place = await withProject();
    await run(["settings", "set", "startupPage", "docs"], place);
    await run(["settings", "set", "theme", "light", "--scope", "project"], place);
    expect(
      (await call(place, "settings", "set", "theme", "", "--scope", "project")).stdout,
    ).toEqual(setting("project", "theme", null, true));
    expect((await call(place, "settings", "set", "startupPage", "")).stdout).toEqual(
      setting("project", "startupPage", "board", true),
    );
    expect(await projectSettings(place)).toEqual(PROJECT_DEFAULTS);
  });

  test("a theme that is not in the registry exits 1 with validation and leaves settings.json", async () => {
    const place = await withProject();
    await run(["settings", "set", "theme", "light", "--scope", "user"], place);
    const file = join(place.home, "settings.json");
    const before = readFileSync(file, "utf8");
    const refused = await run(
      ["settings", "set", "theme", "nope", "--scope", "user", "--json"],
      place,
    );
    expect(refused.exitCode).toBe(1);
    expect(errorOf(refused)).toMatchObject({
      code: "validation",
      details: { rule: "theme-name", values: THEME_NAMES },
    });
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  test("every theme in the registry can be set for the user and for the project", async () => {
    const place = await withProject();
    for (const name of THEME_NAMES) {
      for (const scope of ["user", "project"]) {
        const set = await call(place, "settings", "set", "theme", name, "--scope", scope);
        expect(set).toEqual({ exitCode: 0, stdout: setting(scope, "theme", name, false) });
      }
    }
  });

  test("a theme name from a hand edit is shown as it is, and other keys can still be set", async () => {
    const place = await withProject();
    writeFileSync(join(place.home, "settings.json"), '{ "theme": "nope" }\n');
    expect((await call(place, "settings", "get", "theme", "--scope", "user")).stdout).toEqual(
      setting("user", "theme", "nope", false),
    );
    expect((await run(["settings", "set", "logLevel", "debug"], place)).exitCode).toBe(0);
  });

  test("refused values fail with validation and name the rule", async () => {
    const place = await withProject();
    const rows: [string[], Record<string, unknown>][] = [
      [["logLevel", "loud"], { rule: "log-level", values: ["error", "warn", "info", "debug"] }],
      [["icons", "emoji"], { rule: "icon-set", values: ["unicode", "nerd-font"] }],
      [["editingKeys", "windows"], { rule: "editing-keys", values: ["platform", "mac", "pc"] }],
      [["agentIntegration", "yes"], { rule: "agent-integration" }],
      [["keyBindings", "{"], { rule: "key-bindings" }],
      [["keyBindings", '{"app.quit":"ctrl+q"}'], { rule: "key-bindings" }],
      [["theme", " ", "--scope", "user"], { rule: "theme-name", values: THEME_NAMES }],
      [["name", "two\nlines", "--scope", "user"], { rule: "user-name" }],
      [["startupPage", "tickets"], { rule: "startup-page", values: ["board", "docs"] }],
      [["theme", "a\tb", "--scope", "project"], { rule: "theme-name", values: THEME_NAMES }],
      [["name", "", "--scope", "project"], { rule: "project-name" }],
    ];
    for (const [argv, details] of rows) {
      const result = await call(place, "settings", "set", ...argv);
      expect({ argv, exitCode: result.exitCode, stdout: result.stdout }).toEqual({
        argv,
        exitCode: 1,
        stdout: undefined,
      });
      expect(result.stderr.error).toMatchObject({ code: "validation", details });
    }
    expect(existsSync(join(place.home, "settings.json"))).toBe(false);
    expect(await projectSettings(place)).toEqual(PROJECT_DEFAULTS);
  });

  test("a taken project name fails with name-taken and changes neither the registry nor the database", async () => {
    const place = await withProject();
    const other = await run(["init", "--name", "other", "--json"], { home: place.home });
    expect(other.exitCode).toBe(0);
    const registry = readFileSync(join(place.home, "registry.json"), "utf8");
    const result = await call(place, "settings", "set", "name", "OTHER", "--scope", "project");
    expect(result).toMatchObject({
      exitCode: 1,
      stderr: {
        error: { code: "name-taken", details: { id: JSON.parse(other.stdout).id, name: "other" } },
      },
    });
    expect(readFileSync(join(place.home, "registry.json"), "utf8")).toBe(registry);
    expect(await projectSettings(place)).toEqual(PROJECT_DEFAULTS);
  });

  test("a key both scopes have, without --scope, fails with usage", async () => {
    const place = await withProject();
    expect(await call(place, "settings", "set", "name", "Ada")).toMatchObject({
      exitCode: 2,
      stderr: { error: { code: "usage", details: { key: "name", scopes: ["user", "project"] } } },
    });
  });
});

describe("plain text", () => {
  test("list prints an aligned table, get the value, set the changed row", async () => {
    const place = await withProject();
    await run(["settings", "set", "keyBindings", '{"app.quit":["ctrl+q"]}'], place);
    const lines = (await run(["settings", "list"], place)).stdout.trimEnd().split("\n");
    expect(lines.map((line) => line.split(/ {2,}/))).toEqual([
      ["user", "theme", "dark (default)"],
      ["user", "icons", "unicode (default)"],
      ["user", "keyBindings", '{"app.quit":["ctrl+q"]}'],
      ["user", "editingKeys", "platform (default)"],
      ["user", "name", "(not set)"],
      ["user", "logLevel", "info (default)"],
      ["user", "agentIntegration", "false (default)"],
      ["project", "name", "demo"],
      ["project", "startupPage", "board (default)"],
      ["project", "theme", "(not set)"],
    ]);
    const columns = (line: string) => [...line.matchAll(/(?<= {2})\S/g)].map((m) => m.index);
    expect(new Set(lines.map((line) => JSON.stringify(columns(line)))).size).toBe(1);
    expect((await run(["settings", "get", "startupPage"], place)).stdout).toBe("board\n");
    expect((await run(["settings", "get", "name", "--scope", "user"], place)).stdout).toBe(
      "(not set)\n",
    );
    const set = await run(["settings", "set", "startupPage", "docs"], place);
    expect(set.stdout.trimEnd().split(/ {2,}/)).toEqual(["project", "startupPage", "docs"]);
  });
});

describe("the log level", () => {
  test("set to debug in the user settings, the next call writes debug lines", async () => {
    const place = await withProject();
    await run(["probe"], place);
    expect(logEvents(place.home)).not.toContain("test.probe");
    expect((await run(["settings", "set", "logLevel", "debug"], place)).exitCode).toBe(0);
    const probed = await run(["probe"], place);
    expect(probed.stderr).toBe("");
    expect(logEvents(place.home).filter((event) => event === "test.probe")).toHaveLength(1);
  });

  test("set to error, an info line is not written; --debug still writes debug lines", async () => {
    const place = await withProject();
    await run(["settings", "set", "logLevel", "error"], place);
    const before = logEvents(place.home).length;
    await run(["probe"], place);
    expect(logEvents(place.home)).toHaveLength(before);
    await run(["probe", "--debug"], place);
    expect(logEvents(place.home).slice(before)).toEqual(["test.probe", "cli.call"]);
  });

  test("an invalid level exits 1 with validation and leaves the file unchanged", async () => {
    const place = await withProject();
    await run(["settings", "set", "theme", "light", "--scope", "user"], place);
    const file = join(place.home, "settings.json");
    const before = readFileSync(file);
    const result = await run(["settings", "set", "logLevel", "verbose", "--json"], place);
    expect(result.exitCode).toBe(1);
    expect(errorOf(result)).toMatchObject({ code: "validation", details: { rule: "log-level" } });
    expect(readFileSync(file).equals(before)).toBe(true);
  });
});

describe("a settings file that does not read", () => {
  test("fails every command with an error naming the file and the key, and is never written over", async () => {
    const place = await withProject();
    const file = join(place.home, "settings.json");
    writeFileSync(file, '{"logLevel":"loud"}');
    for (const argv of [
      ["settings", "list", "--scope", "user"],
      ["settings", "set", "logLevel", "info"],
      ["settings", "set", "startupPage", "docs"],
      ["project", "list"],
    ]) {
      const result = await run([...argv, "--json"], place);
      expect(result.exitCode).toBe(1);
      expect(errorOf(result)).toMatchObject({
        code: "validation",
        details: { rule: "settings-file", file, key: "logLevel" },
      });
    }
    expect(readFileSync(file, "utf8")).toBe('{"logLevel":"loud"}');
    writeFileSync(file, "not json");
    const unparsed = errorOf(await run(["settings", "get", "icons", "--json"], place));
    expect(unparsed.details).toEqual({ rule: "settings-file", file });
    writeFileSync(file, "{}");
    expect(await projectSettings(place)).toEqual(PROJECT_DEFAULTS);
  });

  test("does not stop --version or --help", async () => {
    const place = await withProject();
    writeFileSync(join(place.home, "settings.json"), "not json");
    for (const argv of [["--version"], ["--help"], ["settings", "set", "--help"]]) {
      expect((await run(argv, place)).exitCode).toBe(0);
    }
    const none = await run([], place);
    expect(none.exitCode).toBe(2);
    expect(none.stdout).toStartWith("hacopa ");
  });
});

describe("the project's startup page", () => {
  test("set to docs, it changes the project database and leaves registry.json and settings.json byte-identical", async () => {
    const place = await withProject();
    await run(["settings", "set", "theme", "light", "--scope", "user"], place);
    const registry = readFileSync(join(place.home, "registry.json"));
    const settings = readFileSync(join(place.home, "settings.json"));
    const result = await run(["settings", "set", "startupPage", "docs"], place);
    expect(result.exitCode).toBe(0);
    expect((await call(place, "settings", "get", "startupPage")).stdout).toMatchObject({
      value: "docs",
    });
    expect(readFileSync(join(place.home, "registry.json")).equals(registry)).toBe(true);
    expect(readFileSync(join(place.home, "settings.json")).equals(settings)).toBe(true);
  });
});

describe("renaming a project", () => {
  test("--project takes the new name, the old one is not-found, and projects/ is unchanged", async () => {
    const place = await withProject("first");
    const folders = projectFolders(place.home);
    const elsewhere = { home: place.home, cwd: workFolder() };
    const renamed = await run(
      ["settings", "set", "name", "second", "--scope", "project", "--project", "first", "--json"],
      elsewhere,
    );
    expect(renamed.exitCode).toBe(0);
    const found = await run(["where", "--json", "--project", "second"], elsewhere);
    expect(JSON.parse(found.stdout)).toEqual({
      id: place.id,
      name: "second",
      record: { id: place.id, name: "second" },
    });
    const old = await run(["where", "--json", "--project", "first"], elsewhere);
    expect(old.exitCode).toBe(1);
    expect(errorOf(old).code).toBe("not-found");
    expect(projectFolders(place.home)).toEqual(folders);
    expect(registryOf(place.home).projects.map((p) => [p.id, p.name])).toEqual([
      [place.id, "second"],
    ]);
  });

  test("succeeds and prints the new name while another setting's row is invalid", async () => {
    const place = await withProject("first");
    const db = new Database(join(place.home, "projects", place.id, "project.db"));
    db.run("INSERT INTO setting (key, value) VALUES ('theme', '')");
    db.close();
    const renamed = await run(
      ["settings", "set", "name", "second", "--scope", "project", "--json"],
      place,
    );
    expect(renamed.exitCode).toBe(0);
    expect(JSON.parse(renamed.stdout)).toEqual({
      scope: "project",
      key: "name",
      value: "second",
      isDefault: false,
    });
    expect(registryOf(place.home).projects.map((p) => p.name)).toEqual(["second"]);
    const listed = await run(["settings", "list", "--scope", "project", "--json"], place);
    expect(errorOf(listed).details).toEqual({ rule: "project-setting", key: "theme" });
  });

  test("stopped between its two writes, the project still opens and the next rename succeeds", async () => {
    const place = await withProject("first");
    const registry = readFileSync(join(place.home, "registry.json"), "utf8");
    const crashed = Bun.spawn(
      [process.execPath, CRASH_ENTRY, "settings", "set", "name", "second", "--scope", "project"],
      {
        cwd: place.cwd,
        env: { ...process.env, HACOPA_HOME: place.home },
        stdout: "ignore",
        stderr: "ignore",
      },
    );
    await crashed.exited;
    expect(crashed.signalCode).toBe("SIGKILL");
    expect(readFileSync(join(place.home, "registry.json"), "utf8")).toBe(registry);
    const opened = await run(["where", "--json", "--project", "first"], place);
    expect(JSON.parse(opened.stdout)).toEqual({
      id: place.id,
      name: "first",
      record: { id: place.id, name: "second" },
    });
    expect((await run(["where"], place)).exitCode).toBe(0);
    const again = await run(["settings", "set", "name", "third", "--scope", "project"], place);
    expect(again.exitCode).toBe(0);
    expect(registryOf(place.home).projects.map((p) => p.name)).toEqual(["third"]);
    expect(
      (await call(place, "settings", "get", "name", "--scope", "project")).stdout,
    ).toMatchObject({ value: "third" });
  });
});
