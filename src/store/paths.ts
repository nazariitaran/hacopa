import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { HacopaError } from "../core/errors.ts";
import { isProjectId } from "../core/ids.ts";

export { isProjectId, PROJECT_ID_PATTERN } from "../core/ids.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** An empty `HACOPA_HOME` counts as unset, as an empty XDG variable does. */
export function dataFolder(env: Env = process.env): string {
  const home = env.HACOPA_HOME;
  if (home === undefined || home === "") return join(homedir(), ".hacopa");
  if (!isAbsolute(home)) {
    throw new HacopaError("validation", "HACOPA_HOME must be an absolute path", {
      rule: "hacopa-home-absolute",
    });
  }
  return resolve(home);
}

function inside(data: string, ...parts: string[]): string {
  const path = resolve(data, ...parts);
  const rel = relative(data, path);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    throw new HacopaError("validation", "the path leaves the data folder", {
      rule: "path-inside-data-folder",
    });
  }
  return path;
}

export function registryPath(env: Env = process.env): string {
  return inside(dataFolder(env), "registry.json");
}

export function settingsPath(env: Env = process.env): string {
  return inside(dataFolder(env), "settings.json");
}

/** The last update check's time and answer; a cache the TUI may lose. */
export function updateCheckPath(env: Env = process.env): string {
  return inside(dataFolder(env), "update-check.json");
}

export function logFolder(env: Env = process.env): string {
  return inside(dataFolder(env), "logs");
}

export function projectFolder(id: string, env: Env = process.env): string {
  if (!isProjectId(id)) {
    throw new HacopaError("validation", "not a project id", { rule: "project-id" });
  }
  return inside(dataFolder(env), "projects", id);
}

export function projectDatabasePath(id: string, env: Env = process.env): string {
  return inside(projectFolder(id, env), "project.db");
}

/** The copy a migration makes of the database, next to it, named by its version and the time. */
export function migrationCopyPath(databasePath: string, version: number, time: number): string {
  const stamp = new Date(time).toISOString().replaceAll(":", "-");
  return join(dirname(databasePath), `project-v${version}-${stamp}.db`);
}
