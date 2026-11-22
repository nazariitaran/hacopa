import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { HacopaError } from "../core/errors.ts";
import {
  checkStoredUserSettings,
  type StoredUserSettings,
  USER_SETTING_KEYS,
} from "../core/settings.ts";
import { writeFileAtomically } from "./atomic-file.ts";
import { settingsPath } from "./paths.ts";

type Env = Readonly<Record<string, string | undefined>>;

function broken(path: string, reason: string, key?: string): HacopaError {
  return new HacopaError("validation", `${path} is not a valid settings file: ${reason}`, {
    rule: "settings-file",
    file: path,
    ...(key === undefined ? {} : { key }),
  });
}

/** The user settings as `settings.json` holds them. A missing file holds none; reading creates nothing. */
export function readUserSettings(env: Env): StoredUserSettings {
  const path = settingsPath(env);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw broken(path, "it is not valid JSON");
  }
  try {
    return checkStoredUserSettings(value);
  } catch (error) {
    if (!(error instanceof HacopaError)) throw error;
    const key = error.details.key;
    throw broken(path, error.message, typeof key === "string" ? key : undefined);
  }
}

/**
 * Replaces `settings.json` atomically. There is no lock: of two writes at once, the last one to
 * rename its file wins.
 */
export function writeUserSettings(env: Env, settings: StoredUserSettings): void {
  const path = settingsPath(env);
  const ordered = Object.fromEntries(
    USER_SETTING_KEYS.filter((key) => settings[key] !== undefined).map((key) => [
      key,
      settings[key],
    ]),
  );
  try {
    checkStoredUserSettings(ordered);
  } catch (error) {
    if (!(error instanceof HacopaError)) throw error;
    throw new HacopaError(
      "unexpected",
      `refusing to write an invalid settings file: ${error.message}`,
    );
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileAtomically(path, `${JSON.stringify(ordered, null, 2)}\n`);
}
