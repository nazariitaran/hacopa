import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HacopaError } from "../../src/core/errors.ts";
import { readUserSettings, writeUserSettings } from "../../src/store/settings-file.ts";
import { freshHome } from "../workspace.ts";

function refusal(work: () => unknown): HacopaError {
  try {
    work();
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

function place(): { env: { HACOPA_HOME: string }; file: string; home: string } {
  const home = freshHome();
  return { env: { HACOPA_HOME: home }, file: join(home, "settings.json"), home };
}

describe("settings.json", () => {
  test("a missing file holds no settings, and reading it creates nothing", () => {
    const { env, home } = place();
    expect(readUserSettings(env)).toEqual({});
    expect(readdirSync(home)).toEqual([]);
  });

  test("a write is read back, its keys in their fixed order, with no file left beside it", () => {
    const { env, file, home } = place();
    writeUserSettings(env, { logLevel: "debug", theme: "light" });
    expect(readUserSettings(env)).toEqual({ theme: "light", logLevel: "debug" });
    expect(readFileSync(file, "utf8")).toBe('{\n  "theme": "light",\n  "logLevel": "debug"\n}\n');
    expect(readdirSync(home)).toEqual(["settings.json"]);
  });

  test("a write of invalid settings is refused and leaves the file as it was", () => {
    const { env, file } = place();
    writeUserSettings(env, { theme: "light" });
    const before = readFileSync(file, "utf8");
    const invalid = { logLevel: "loud" } as unknown as Parameters<typeof writeUserSettings>[1];
    const error = refusal(() => writeUserSettings(env, invalid));
    expect(error.code).toBe("unexpected");
    expect(error.message).toStartWith("refusing to write an invalid settings file");
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  test("a write creates the data folder", () => {
    const home = join(freshHome(), "new");
    writeUserSettings({ HACOPA_HOME: home }, { icons: "nerd-font" });
    expect(existsSync(join(home, "settings.json"))).toBe(true);
  });

  test("a file that does not parse names the file", () => {
    const { env, file } = place();
    writeFileSync(file, "{ theme: dark");
    const error = refusal(() => readUserSettings(env));
    expect([error.code, error.details]).toEqual(["validation", { rule: "settings-file", file }]);
    expect(error.message).toBe(`${file} is not a valid settings file: it is not valid JSON`);
  });

  test("an unknown key or a bad value names the file and the key", () => {
    const { env, file } = place();
    const cases: [string, string, string][] = [
      ['{"view":"board"}', "view", '"view" is not a user setting'],
      ['{"logLevel":"loud"}', "logLevel", 'the key "logLevel": logLevel is one of'],
      ['{"agentIntegration":"yes"}', "agentIntegration", 'the key "agentIntegration"'],
      ['{"keyBindings":{"app.quit":"q"}}', "keyBindings", 'the key "keyBindings"'],
    ];
    for (const [text, key, reason] of cases) {
      writeFileSync(file, text);
      const error = refusal(() => readUserSettings(env));
      expect([error.code, error.details]).toEqual([
        "validation",
        { rule: "settings-file", file, key },
      ]);
      expect(error.message).toStartWith(`${file} is not a valid settings file: ${reason}`);
    }
  });

  test("a file that is not an object names the file", () => {
    const { env, file } = place();
    writeFileSync(file, "[]");
    expect(refusal(() => readUserSettings(env)).details).toEqual({ rule: "settings-file", file });
  });

  test("a folder in the file's place is an error, not an empty file", () => {
    const { env, file } = place();
    mkdirSync(file);
    expect(() => readUserSettings(env)).toThrow();
  });
});
