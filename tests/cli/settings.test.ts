import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CommandSpec } from "../../src/cli/registry.ts";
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

const PROJECT_ID = /[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g;

/** The call's exit code and its JSON document, with folders and project ids masked. */
async function snap(place: Place, ...argv: string[]) {
  const result = await run([...argv, "--json"], place);
  const mask = (text: string) =>
    text
      .replaceAll(place.home, "<home>")
      .replaceAll(realpathSync(place.cwd), "<cwd>")
      .replace(PROJECT_ID, "<id>");
  return {
    exitCode: result.exitCode,
    ...(result.stdout === "" ? {} : { stdout: JSON.parse(mask(result.stdout)) }),
    ...(result.stderr === "" ? {} : { stderr: JSON.parse(mask(result.stderr)) }),
  };
}

function errorOf(result: { stderr: string }) {
  return JSON.parse(result.stderr).error as {
    code: string;
    message: string;
    details: Record<string, unknown>;
  };
}

function settingRows(place: Place): Record<string, string> {
  const db = new Database(join(place.home, "projects", place.id, "project.db"), { readonly: true });
  try {
    const all = db
      .query<{ key: string; value: string }, []>("SELECT key, value FROM setting")
      .all();
    return Object.fromEntries(all.map((row) => [row.key, row.value]));
  } finally {
    db.close();
  }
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
    expect(await snap(place, "settings", "list")).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": [
          {
            "isDefault": true,
            "key": "theme",
            "scope": "user",
            "value": "dark",
          },
          {
            "isDefault": true,
            "key": "icons",
            "scope": "user",
            "value": "unicode",
          },
          {
            "isDefault": true,
            "key": "keyBindings",
            "scope": "user",
            "value": {},
          },
          {
            "isDefault": true,
            "key": "editingKeys",
            "scope": "user",
            "value": "platform",
          },
          {
            "isDefault": true,
            "key": "name",
            "scope": "user",
            "value": null,
          },
          {
            "isDefault": true,
            "key": "logLevel",
            "scope": "user",
            "value": "info",
          },
          {
            "isDefault": true,
            "key": "agentIntegration",
            "scope": "user",
            "value": false,
          },
          {
            "isDefault": false,
            "key": "name",
            "scope": "project",
            "value": "demo",
          },
          {
            "isDefault": true,
            "key": "startupPage",
            "scope": "project",
            "value": "board",
          },
          {
            "isDefault": true,
            "key": "theme",
            "scope": "project",
            "value": null,
          },
        ],
      }
    `);
  });

  test("--scope user needs no project", async () => {
    const place = await withProject();
    const result = await snap(
      { ...place, cwd: workFolder() },
      "settings",
      "list",
      "--scope",
      "user",
    );
    expect(result).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": [
          {
            "isDefault": true,
            "key": "theme",
            "scope": "user",
            "value": "dark",
          },
          {
            "isDefault": true,
            "key": "icons",
            "scope": "user",
            "value": "unicode",
          },
          {
            "isDefault": true,
            "key": "keyBindings",
            "scope": "user",
            "value": {},
          },
          {
            "isDefault": true,
            "key": "editingKeys",
            "scope": "user",
            "value": "platform",
          },
          {
            "isDefault": true,
            "key": "name",
            "scope": "user",
            "value": null,
          },
          {
            "isDefault": true,
            "key": "logLevel",
            "scope": "user",
            "value": "info",
          },
          {
            "isDefault": true,
            "key": "agentIntegration",
            "scope": "user",
            "value": false,
          },
        ],
      }
    `);
  });

  test("--scope project after changes", async () => {
    const place = await withProject();
    await run(["settings", "set", "startupPage", "docs"], place);
    await run(["settings", "set", "theme", "light", "--scope", "project"], place);
    expect(await snap(place, "settings", "list", "--scope", "project")).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": [
          {
            "isDefault": false,
            "key": "name",
            "scope": "project",
            "value": "demo",
          },
          {
            "isDefault": false,
            "key": "startupPage",
            "scope": "project",
            "value": "docs",
          },
          {
            "isDefault": false,
            "key": "theme",
            "scope": "project",
            "value": "light",
          },
        ],
      }
    `);
  });

  test("without --scope in a folder with no project fails with no-project", async () => {
    const place = await withProject();
    const result = await snap({ ...place, cwd: workFolder() }, "settings", "list");
    expect(result).toMatchInlineSnapshot(`
      {
        "exitCode": 1,
        "stderr": {
          "error": {
            "code": "no-project",
            "details": {
              "projects": [
                "demo",
              ],
            },
            "message": "no project opens <cwd>; run "hacopa init" to create one, "hacopa init --link <name>" to open an existing one here, or pass --project <name>; the projects: demo",
          },
        },
      }
    `);
  });

  test("an unknown scope fails with validation", async () => {
    const place = await withProject();
    expect(await snap(place, "settings", "list", "--scope", "all")).toMatchInlineSnapshot(`
      {
        "exitCode": 1,
        "stderr": {
          "error": {
            "code": "validation",
            "details": {
              "rule": "settings-scope",
              "scopes": [
                "user",
                "project",
              ],
            },
            "message": "--scope takes one of user, project",
          },
        },
      }
    `);
  });
});

describe("settings get --json", () => {
  test("a user setting, its scope taken from the key", async () => {
    const place = await withProject();
    expect(await snap(place, "settings", "get", "logLevel")).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": {
          "isDefault": true,
          "key": "logLevel",
          "scope": "user",
          "value": "info",
        },
      }
    `);
  });

  test("a project setting, its scope taken from the key", async () => {
    const place = await withProject();
    expect(await snap(place, "settings", "get", "startupPage")).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": {
          "isDefault": true,
          "key": "startupPage",
          "scope": "project",
          "value": "board",
        },
      }
    `);
  });

  test("a key both scopes have, with --scope", async () => {
    const place = await withProject();
    expect(await snap(place, "settings", "get", "name", "--scope", "user")).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": {
          "isDefault": true,
          "key": "name",
          "scope": "user",
          "value": null,
        },
      }
    `);
    expect(
      await snap(place, "settings", "get", "theme", "--scope", "project"),
    ).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": {
          "isDefault": true,
          "key": "theme",
          "scope": "project",
          "value": null,
        },
      }
    `);
  });

  test("a key both scopes have, without --scope, fails with usage", async () => {
    const place = await withProject();
    expect(await snap(place, "settings", "get", "theme")).toMatchInlineSnapshot(`
      {
        "exitCode": 2,
        "stderr": {
          "error": {
            "code": "usage",
            "details": {
              "key": "theme",
              "scopes": [
                "user",
                "project",
              ],
            },
            "message": ""theme" is a user and a project setting; pass --scope user or --scope project; see "hacopa settings get --help"",
          },
        },
      }
    `);
  });

  test("an unknown key fails with not-found", async () => {
    const place = await withProject();
    expect(await snap(place, "settings", "get", "view")).toMatchInlineSnapshot(`
      {
        "exitCode": 1,
        "stderr": {
          "error": {
            "code": "not-found",
            "details": {
              "key": "view",
              "keys": {
                "project": [
                  "name",
                  "startupPage",
                  "theme",
                ],
                "user": [
                  "theme",
                  "icons",
                  "keyBindings",
                  "editingKeys",
                  "name",
                  "logLevel",
                  "agentIntegration",
                ],
              },
            },
            "message": "there is no setting "view"; the user settings: theme, icons, keyBindings, editingKeys, name, logLevel, agentIntegration; the project settings: name, startupPage, theme",
          },
        },
      }
    `);
  });

  test("a key that the scope does not have fails with not-found", async () => {
    const place = await withProject();
    expect(
      await snap(place, "settings", "get", "startupPage", "--scope", "user"),
    ).toMatchInlineSnapshot(`
      {
        "exitCode": 1,
        "stderr": {
          "error": {
            "code": "not-found",
            "details": {
              "key": "startupPage",
              "keys": [
                "theme",
                "icons",
                "keyBindings",
                "editingKeys",
                "name",
                "logLevel",
                "agentIntegration",
              ],
              "scope": "user",
            },
            "message": "there is no user setting "startupPage"; the user settings: theme, icons, keyBindings, editingKeys, name, logLevel, agentIntegration",
          },
        },
      }
    `);
  });
});

describe("settings set --json", () => {
  test("each user setting prints the setting after the change", async () => {
    const place = await withProject();
    const results = [];
    for (const [key, value] of [
      ["theme", "light"],
      ["icons", "nerd-font"],
      ["keyBindings", '{"app.quit":["ctrl+q"],"app.refresh":["ctrl+r","f5"]}'],
      ["editingKeys", "pc"],
      ["name", "Ada"],
      ["logLevel", "warn"],
      ["agentIntegration", "true"],
    ] as const) {
      results.push(await snap(place, "settings", "set", key, value, "--scope", "user"));
    }
    expect(results).toMatchInlineSnapshot(`
      [
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "theme",
            "scope": "user",
            "value": "light",
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "icons",
            "scope": "user",
            "value": "nerd-font",
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "keyBindings",
            "scope": "user",
            "value": {
              "app.quit": [
                "ctrl+q",
              ],
              "app.refresh": [
                "ctrl+r",
                "f5",
              ],
            },
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "editingKeys",
            "scope": "user",
            "value": "pc",
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "name",
            "scope": "user",
            "value": "Ada",
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "logLevel",
            "scope": "user",
            "value": "warn",
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "agentIntegration",
            "scope": "user",
            "value": true,
          },
        },
      ]
    `);
    expect(readFileSync(join(place.home, "settings.json"), "utf8")).toMatchInlineSnapshot(`
      "{
        "theme": "light",
        "icons": "nerd-font",
        "keyBindings": {
          "app.quit": [
            "ctrl+q"
          ],
          "app.refresh": [
            "ctrl+r",
            "f5"
          ]
        },
        "editingKeys": "pc",
        "name": "Ada",
        "logLevel": "warn",
        "agentIntegration": true
      }
      "
    `);
  });

  test("an empty value puts a user setting back to its default and removes its key", async () => {
    const place = await withProject();
    await run(["settings", "set", "name", "Ada", "--scope", "user"], place);
    await run(["settings", "set", "logLevel", "warn"], place);
    expect(
      await snap(place, "settings", "set", "name", "", "--scope", "user"),
    ).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": {
          "isDefault": true,
          "key": "name",
          "scope": "user",
          "value": null,
        },
      }
    `);
    expect(await snap(place, "settings", "set", "logLevel", "")).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "stdout": {
          "isDefault": true,
          "key": "logLevel",
          "scope": "user",
          "value": "info",
        },
      }
    `);
    expect(readFileSync(join(place.home, "settings.json"), "utf8")).toBe("{}\n");
  });

  test("each project setting prints the setting after the change", async () => {
    const place = await withProject();
    const results = [
      await snap(place, "settings", "set", "startupPage", "docs"),
      await snap(place, "settings", "set", "theme", "light", "--scope", "project"),
      await snap(place, "settings", "set", "name", "renamed", "--scope", "project"),
    ];
    expect(results).toMatchInlineSnapshot(`
      [
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "startupPage",
            "scope": "project",
            "value": "docs",
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "theme",
            "scope": "project",
            "value": "light",
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": false,
            "key": "name",
            "scope": "project",
            "value": "renamed",
          },
        },
      ]
    `);
  });

  test("an empty value removes the project's theme and startup page", async () => {
    const place = await withProject();
    await run(["settings", "set", "startupPage", "docs"], place);
    await run(["settings", "set", "theme", "light", "--scope", "project"], place);
    const results = [
      await snap(place, "settings", "set", "theme", "", "--scope", "project"),
      await snap(place, "settings", "set", "startupPage", ""),
    ];
    expect(results).toMatchInlineSnapshot(`
      [
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": true,
            "key": "theme",
            "scope": "project",
            "value": null,
          },
        },
        {
          "exitCode": 0,
          "stdout": {
            "isDefault": true,
            "key": "startupPage",
            "scope": "project",
            "value": "board",
          },
        },
      ]
    `);
    expect(settingRows(place)).toEqual({ "project-id": place.id, "project-name": "demo" });
  });

  test("a theme that is not in the registry exits 1 with validation and leaves settings.json", async () => {
    const place = await withProject();
    await run(["settings", "set", "theme", "light", "--scope", "user"], place);
    const file = join(place.home, "settings.json");
    const before = readFileSync(file, "utf8");
    const argv = ["settings", "set", "theme", "nope", "--scope", "user", "--json"];
    const refused = await run(argv, place);
    expect(refused.exitCode).toBe(1);
    const names = [
      "dark",
      "light",
      "catppuccin-latte",
      "catppuccin-mocha",
      "github-dark",
      "github-light",
      "high-contrast-dark",
      "high-contrast-light",
      "monokai",
    ];
    expect(errorOf(refused)).toEqual({
      code: "validation",
      message: `theme is one of ${names.join(", ")}`,
      details: { rule: "theme-name", values: names },
    });
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  test("every theme in the registry can be set for the user and for the project", async () => {
    const place = await withProject();
    for (const name of THEME_NAMES) {
      for (const scope of ["user", "project"]) {
        const set = await snap(place, "settings", "set", "theme", name, "--scope", scope);
        expect(set).toEqual({
          exitCode: 0,
          stdout: { scope, key: "theme", value: name, isDefault: false },
        });
      }
    }
  });

  test("a theme name from a hand edit is shown as it is, and other keys can still be set", async () => {
    const place = await withProject();
    writeFileSync(join(place.home, "settings.json"), '{ "theme": "nope" }\n');
    expect((await snap(place, "settings", "get", "theme", "--scope", "user")).stdout).toEqual({
      scope: "user",
      key: "theme",
      value: "nope",
      isDefault: false,
    });
    expect((await run(["settings", "set", "logLevel", "debug"], place)).exitCode).toBe(0);
  });

  test("refused values fail with validation and name the rule", async () => {
    const place = await withProject();
    const results = [];
    for (const argv of [
      ["logLevel", "loud"],
      ["icons", "emoji"],
      ["editingKeys", "windows"],
      ["agentIntegration", "yes"],
      ["keyBindings", "{"],
      ["keyBindings", '{"app.quit":"ctrl+q"}'],
      ["theme", " ", "--scope", "user"],
      ["theme", "nope", "--scope", "user"],
      ["name", "two\nlines", "--scope", "user"],
      ["startupPage", "tickets"],
      ["theme", "a\tb", "--scope", "project"],
      ["name", "", "--scope", "project"],
    ]) {
      results.push(await snap(place, "settings", "set", ...argv));
    }
    expect(results).toMatchInlineSnapshot(`
      [
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "log-level",
                "values": [
                  "error",
                  "warn",
                  "info",
                  "debug",
                ],
              },
              "message": "logLevel is one of error, warn, info, debug",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "icon-set",
                "values": [
                  "unicode",
                  "nerd-font",
                ],
              },
              "message": "icons is one of unicode, nerd-font",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "editing-keys",
                "values": [
                  "platform",
                  "mac",
                  "pc",
                ],
              },
              "message": "editingKeys is one of platform, mac, pc",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "agent-integration",
              },
              "message": "agentIntegration is true or false",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "key-bindings",
              },
              "message": "keyBindings is not valid JSON",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "key-bindings",
              },
              "message": "keyBindings gives each command a list of keys",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "theme-name",
                "values": [
                  "dark",
                  "light",
                  "catppuccin-latte",
                  "catppuccin-mocha",
                  "github-dark",
                  "github-light",
                  "high-contrast-dark",
                  "high-contrast-light",
                  "monokai",
                ],
              },
              "message": "theme is one of dark, light, catppuccin-latte, catppuccin-mocha, github-dark, github-light, high-contrast-dark, high-contrast-light, monokai",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "theme-name",
                "values": [
                  "dark",
                  "light",
                  "catppuccin-latte",
                  "catppuccin-mocha",
                  "github-dark",
                  "github-light",
                  "high-contrast-dark",
                  "high-contrast-light",
                  "monokai",
                ],
              },
              "message": "theme is one of dark, light, catppuccin-latte, catppuccin-mocha, github-dark, github-light, high-contrast-dark, high-contrast-light, monokai",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "user-name",
              },
              "message": "a user name cannot contain a control character",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "startup-page",
                "values": [
                  "board",
                  "docs",
                ],
              },
              "message": "the startup page is one of board, docs",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "theme-name",
                "values": [
                  "dark",
                  "light",
                  "catppuccin-latte",
                  "catppuccin-mocha",
                  "github-dark",
                  "github-light",
                  "high-contrast-dark",
                  "high-contrast-light",
                  "monokai",
                ],
              },
              "message": "theme is one of dark, light, catppuccin-latte, catppuccin-mocha, github-dark, github-light, high-contrast-dark, high-contrast-light, monokai",
            },
          },
        },
        {
          "exitCode": 1,
          "stderr": {
            "error": {
              "code": "validation",
              "details": {
                "rule": "project-name",
              },
              "message": "a project name cannot be blank",
            },
          },
        },
      ]
    `);
    expect(existsSync(join(place.home, "settings.json"))).toBe(false);
    expect(settingRows(place)).toEqual({ "project-id": place.id, "project-name": "demo" });
  });

  test("a taken project name fails with name-taken and changes neither the registry nor the database", async () => {
    const place = await withProject();
    expect((await run(["init", "--name", "other"], { home: place.home })).exitCode).toBe(0);
    const registry = readFileSync(join(place.home, "registry.json"), "utf8");
    const result = await snap(place, "settings", "set", "name", "OTHER", "--scope", "project");
    expect(result).toMatchInlineSnapshot(`
      {
        "exitCode": 1,
        "stderr": {
          "error": {
            "code": "name-taken",
            "details": {
              "id": "<id>",
              "name": "other",
            },
            "message": "a project named "other" exists",
          },
        },
      }
    `);
    expect(readFileSync(join(place.home, "registry.json"), "utf8")).toBe(registry);
    expect(settingRows(place)["project-name"]).toBe("demo");
  });

  test("a key both scopes have, without --scope, fails with usage", async () => {
    const place = await withProject();
    expect(await snap(place, "settings", "set", "name", "Ada")).toMatchInlineSnapshot(`
      {
        "exitCode": 2,
        "stderr": {
          "error": {
            "code": "usage",
            "details": {
              "key": "name",
              "scopes": [
                "user",
                "project",
              ],
            },
            "message": ""name" is a user and a project setting; pass --scope user or --scope project; see "hacopa settings set --help"",
          },
        },
      }
    `);
  });
});

describe("plain text", () => {
  test("list prints a table, get the value, set the changed row", async () => {
    const place = await withProject();
    await run(["settings", "set", "keyBindings", '{"app.quit":["ctrl+q"]}'], place);
    const list = await run(["settings", "list"], place);
    expect(list.stdout).toBe(
      [
        "user     theme             dark (default)",
        "user     icons             unicode (default)",
        'user     keyBindings       {"app.quit":["ctrl+q"]}',
        "user     editingKeys       platform (default)",
        "user     name              (not set)",
        "user     logLevel          info (default)",
        "user     agentIntegration  false (default)",
        "project  name              demo",
        "project  startupPage       board (default)",
        "project  theme             (not set)",
        "",
      ].join("\n"),
    );
    expect((await run(["settings", "get", "startupPage"], place)).stdout).toBe("board\n");
    expect((await run(["settings", "get", "name", "--scope", "user"], place)).stdout).toBe(
      "(not set)\n",
    );
    const set = await run(["settings", "set", "startupPage", "docs"], place);
    expect(set.stdout).toBe("project  startupPage  docs\n");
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
      expect(errorOf(result)).toEqual({
        code: "validation",
        message: `${file} is not a valid settings file: the key "logLevel": logLevel is one of error, warn, info, debug`,
        details: { rule: "settings-file", file, key: "logLevel" },
      });
    }
    expect(readFileSync(file, "utf8")).toBe('{"logLevel":"loud"}');
    expect(settingRows(place)["startup-page"]).toBeUndefined();
    writeFileSync(file, "not json");
    const unparsed = errorOf(await run(["settings", "get", "icons", "--json"], place));
    expect(unparsed.details).toEqual({ rule: "settings-file", file });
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
    expect(settingRows(place)["startup-page"]).toBe("docs");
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
    expect(settingRows(place)["project-name"]).toBe("second");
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
    expect(settingRows(place)["project-name"]).toBe("third");
  });
});
