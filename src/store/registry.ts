import { Database, SQLiteError } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { HacopaError } from "../core/errors.ts";
import { isProjectId, registryPath } from "./paths.ts";

type Env = Readonly<Record<string, string | undefined>>;

export const REGISTRY_VERSION = 1;
export const REGISTRY_LOCK_TIMEOUT_MS = 5000;

export interface RegistryProject {
  readonly id: string;
  readonly name: string;
  /** Absolute paths with symlinks resolved. */
  readonly folders: readonly string[];
}

export interface Registry {
  readonly projects: readonly RegistryProject[];
}

export interface RegistryOptions {
  readonly env?: Env;
  readonly lockTimeoutMs?: number;
}

/** Holds the registry lock until `release()`, or the end of a `using` block. */
export interface RegistryLock extends Disposable {
  read(): Registry;
  write(registry: Registry): void;
  release(): void;
}

const EMPTY: Registry = { projects: [] };
const TEMP_FILE = /^registry\.json\.\d+\.[0-9a-f]+\.tmp$/;

function nameKey(name: string): string {
  return name.toLowerCase();
}

export function projectById(registry: Registry, id: string): RegistryProject | undefined {
  return registry.projects.find((project) => project.id === id);
}

/** Names are compared ignoring case. */
export function projectByName(registry: Registry, name: string): RegistryProject | undefined {
  const key = nameKey(name);
  return registry.projects.find((project) => nameKey(project.name) === key);
}

/** Compares exactly; pass the folder through `canonicalFolder` first. */
export function projectByFolder(registry: Registry, folder: string): RegistryProject | undefined {
  return registry.projects.find((project) => project.folders.includes(folder));
}

/** The folder as an absolute path with symlinks resolved. It must exist and be a folder. */
export function canonicalFolder(folder: string): string {
  let path: string;
  try {
    path = realpathSync(folder);
  } catch {
    throw new HacopaError("validation", "the folder does not exist", { rule: "project-folder" });
  }
  if (!statSync(path).isDirectory()) {
    throw new HacopaError("validation", "the path is not a folder", { rule: "project-folder" });
  }
  return path;
}

function checkName(registry: Registry, name: string, self?: string): void {
  if (name === "") {
    throw new HacopaError("validation", "a project name cannot be empty", {
      rule: "project-name",
    });
  }
  const other = projectByName(registry, name);
  if (other !== undefined && other.id !== self) {
    throw new HacopaError("name-taken", `a project named "${other.name}" exists`, {
      name: other.name,
      id: other.id,
    });
  }
}

function checkFolderFree(registry: Registry, folder: string, self?: string): void {
  const owner = projectByFolder(registry, folder);
  if (owner !== undefined && owner.id !== self) {
    throw new HacopaError("project-exists", `the folder already opens project "${owner.name}"`, {
      id: owner.id,
      name: owner.name,
    });
  }
}

function existing(registry: Registry, id: string): RegistryProject {
  const project = projectById(registry, id);
  if (project === undefined) {
    throw new HacopaError("not-found", `no project has the id ${id}`, { id });
  }
  return project;
}

function replace(registry: Registry, project: RegistryProject): Registry {
  return {
    projects: registry.projects.map((p) => (p.id === project.id ? project : p)),
  };
}

/** Returns the registry with the project added. Its folders are made canonical. */
export function withProject(registry: Registry, project: RegistryProject): Registry {
  if (!isProjectId(project.id)) {
    throw new HacopaError("validation", "not a project id", { rule: "project-id" });
  }
  if (projectById(registry, project.id) !== undefined) {
    throw new HacopaError("unexpected", `a project with the id ${project.id} exists`, {
      id: project.id,
    });
  }
  checkName(registry, project.name);
  const folders: string[] = [];
  for (const folder of project.folders.map(canonicalFolder)) {
    checkFolderFree(registry, folder);
    if (!folders.includes(folder)) folders.push(folder);
  }
  const added = { id: project.id, name: project.name, folders };
  return { projects: [...registry.projects, added] };
}

/** Returns the registry with the folder added to the project. A folder it has already is a no-op. */
export function withFolder(registry: Registry, id: string, folder: string): Registry {
  const project = existing(registry, id);
  const path = canonicalFolder(folder);
  checkFolderFree(registry, path, id);
  if (project.folders.includes(path)) return registry;
  return replace(registry, { ...project, folders: [...project.folders, path] });
}

/** Returns the registry with the project renamed. */
export function withName(registry: Registry, id: string, name: string): Registry {
  const project = existing(registry, id);
  checkName(registry, name, id);
  return replace(registry, { ...project, name });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

function shapeProblem(value: unknown): string | undefined {
  if (!isObject(value) || !hasExactKeys(value, ["version", "projects"])) {
    return "it is not an object with exactly the keys version and projects";
  }
  if (!Array.isArray(value.projects)) return "projects is not a list";
  for (const project of value.projects) {
    if (!isObject(project) || !hasExactKeys(project, ["id", "name", "folders"])) {
      return "a project is not an object with exactly the keys id, name and folders";
    }
    if (typeof project.id !== "string" || !isProjectId(project.id)) {
      return "a project id is not a project id";
    }
    if (typeof project.name !== "string" || project.name === "") {
      return `project ${project.id} has no name`;
    }
    const folders = project.folders;
    if (!Array.isArray(folders) || !folders.every((f) => typeof f === "string" && isAbsolute(f))) {
      return `the folders of project ${project.id} are not a list of absolute paths`;
    }
  }
  return undefined;
}

function duplicateProblem(registry: Registry): string | undefined {
  const ids = new Set<string>();
  const names = new Set<string>();
  const folders = new Set<string>();
  for (const project of registry.projects) {
    if (ids.has(project.id)) return `the id ${project.id} appears twice`;
    ids.add(project.id);
    const key = nameKey(project.name);
    if (names.has(key)) return `the name "${project.name}" appears twice`;
    names.add(key);
    for (const folder of project.folders) {
      if (folders.has(folder)) return `a folder appears twice, the second time in ${project.id}`;
      folders.add(folder);
    }
  }
  return undefined;
}

function broken(path: string, reason: string): HacopaError {
  return new HacopaError("validation", `${path} is not a valid registry file: ${reason}`, {
    rule: "registry-file",
    file: path,
  });
}

function readFile(path: string): Registry {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return EMPTY;
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw broken(path, "it is not valid JSON");
  }
  if (isObject(value) && value.version !== REGISTRY_VERSION) {
    const version = value.version;
    if (typeof version !== "number" || !Number.isInteger(version)) {
      throw broken(path, "version is not a whole number");
    }
    throw new HacopaError(
      "schema-version",
      `${path} has format version ${version}; this hacopa reads version ${REGISTRY_VERSION}`,
      { file: path, version, supported: REGISTRY_VERSION },
    );
  }
  const problem = shapeProblem(value);
  if (problem !== undefined) throw broken(path, problem);
  const registry: Registry = { projects: (value as unknown as Registry).projects };
  const duplicate = duplicateProblem(registry);
  if (duplicate !== undefined) throw broken(path, duplicate);
  return registry;
}

/** A missing file is an empty registry. Reads take no lock: every write is a rename. */
export function readRegistry(options: RegistryOptions = {}): Registry {
  return readFile(registryPath(options.env));
}

function removeLeftoverTemps(path: string): void {
  for (const entry of readdirSync(dirname(path))) {
    if (TEMP_FILE.test(entry)) rmSync(join(dirname(path), entry), { force: true });
  }
}

function writeFile(path: string, registry: Registry): void {
  const projects = registry.projects.map(({ id, name, folders }) => ({ id, name, folders }));
  const file = { version: REGISTRY_VERSION, projects };
  const problem = shapeProblem(file) ?? duplicateProblem(file);
  if (problem !== undefined) {
    throw new HacopaError("unexpected", `refusing to write an invalid registry: ${problem}`);
  }
  const text = `${JSON.stringify(file, null, 2)}\n`;
  // Only a lock holder writes, so any temporary file present was left by a writer that died.
  removeLeftoverTemps(path);
  const temp = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    const fd = openSync(temp, "wx");
    try {
      writeFileSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

const held = new Set<string>();

/**
 * Waits up to `lockTimeoutMs` for the lock. Reading and writing through the handle lets a caller keep
 * the lock across a read, other work (async included) and a write.
 */
export function lockRegistry(options: RegistryOptions = {}): RegistryLock {
  const path = registryPath(options.env);
  const lockPath = join(dirname(path), "registry.lock");
  const timeout = options.lockTimeoutMs ?? REGISTRY_LOCK_TIMEOUT_MS;
  if (!Number.isInteger(timeout) || timeout < 0) {
    throw new HacopaError("unexpected", "the lock timeout must be a whole number of milliseconds");
  }
  if (held.has(lockPath)) {
    throw new HacopaError(
      "unexpected",
      `this process already holds the registry lock ${lockPath}`,
      {
        file: lockPath,
      },
    );
  }
  mkdirSync(dirname(path), { recursive: true });
  // SQLite's exclusive lock is a POSIX record lock, which the kernel drops when its holder dies,
  // so a dead holder never blocks the next writer and no take-over step can race.
  const db = new Database(lockPath, { create: true });
  try {
    db.run(`PRAGMA busy_timeout = ${timeout}`);
    db.run("BEGIN EXCLUSIVE");
  } catch (error) {
    db.close();
    if (error instanceof SQLiteError && error.code === "SQLITE_BUSY") {
      throw new HacopaError(
        "unexpected",
        `the registry lock ${lockPath} stayed held by another process`,
        { file: lockPath },
      );
    }
    throw error;
  }
  held.add(lockPath);
  let open = true;
  const ensureOpen = () => {
    if (!open) {
      throw new HacopaError("unexpected", `the registry lock ${lockPath} was released`, {
        file: lockPath,
      });
    }
  };
  const release = () => {
    if (!open) return;
    open = false;
    held.delete(lockPath);
    db.close();
  };
  return {
    read() {
      ensureOpen();
      return readFile(path);
    },
    write(registry) {
      ensureOpen();
      writeFile(path, registry);
    },
    release,
    [Symbol.dispose]: release,
  };
}

function update(
  change: (registry: Registry) => Registry,
  id: string,
  options: RegistryOptions,
): RegistryProject {
  using lock = lockRegistry(options);
  const next = change(lock.read());
  lock.write(next);
  return existing(next, id);
}

export function addProject(
  project: RegistryProject,
  options: RegistryOptions = {},
): RegistryProject {
  return update((registry) => withProject(registry, project), project.id, options);
}

export function addFolder(
  id: string,
  folder: string,
  options: RegistryOptions = {},
): RegistryProject {
  return update((registry) => withFolder(registry, id, folder), id, options);
}

export function renameProject(
  id: string,
  name: string,
  options: RegistryOptions = {},
): RegistryProject {
  return update((registry) => withName(registry, id, name), id, options);
}
