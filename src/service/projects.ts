import { checkProjectName, defaultProjectName } from "../core/entities/project.ts";
import { HacopaError } from "../core/errors.ts";
import { isProjectId, type ProjectId } from "../core/ids.ts";
import { dataFolder } from "../store/paths.ts";
import {
  canonicalFolder,
  lockRegistry,
  projectByFolder,
  projectById,
  projectByName,
  type Registry,
  type RegistryProject,
  readRegistry,
  withFolder,
  withName,
  withProject,
} from "../store/registry.ts";
import { createProjectDatabase, openProjectDatabase } from "../store/sqlite/sqlite-store.ts";
import { mainCheckoutOf } from "../store/worktree.ts";
import { handleFor, type ProjectHandle, storeOf } from "./handle.ts";

export type { ProjectHandle } from "./handle.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface Project {
  readonly id: ProjectId;
  readonly name: string;
  /** Absolute paths with symlinks resolved. */
  readonly folders: readonly string[];
}

/** A project and the folder a call registered for it. */
export interface RegisteredFolder {
  readonly project: Project;
  readonly folder: string;
}

export interface CallPlace {
  /** The working directory. */
  readonly cwd: string;
  readonly env: Env;
}

function toProject(project: RegistryProject): Project {
  if (!isProjectId(project.id)) {
    throw new HacopaError("unexpected", "the registry holds an id that is not a project id");
  }
  return { id: project.id, name: project.name, folders: project.folders };
}

function names(registry: Registry): string[] {
  return registry.projects.map((p) => p.name);
}

function knownProjects(registry: Registry): string {
  const all = names(registry);
  return all.length === 0 ? "there are no projects" : `the projects: ${all.join(", ")}`;
}

function named(registry: Registry, name: string): Project {
  const project = projectByName(registry, name);
  if (project !== undefined) return toProject(project);
  throw new HacopaError("not-found", `no project is named "${name}"; ${knownProjects(registry)}`, {
    name,
    projects: names(registry),
  });
}

/** Names are compared ignoring case. An unknown name is `not-found`, listing the names. */
export function findProjectIdByName(name: string, env: Env): ProjectId {
  return named(readRegistry({ env }), name).id;
}

export function listProjects(env: Env): Project[] {
  return readRegistry({ env }).projects.map(toProject);
}

/**
 * The working directory and the folder `init` registers for it: the main checkout when the working
 * directory is the root of a linked worktree, the working directory itself otherwise.
 */
function initFolders(cwd: string): { folder: string; target: string } {
  const folder = canonicalFolder(cwd);
  return { folder, target: mainCheckoutOf(folder) ?? folder };
}

/** Where every project's data lives: `~/.hacopa`, or what `HACOPA_HOME` names. */
export function dataFolderOf(env: Readonly<Record<string, string | undefined>>): string {
  return dataFolder(env);
}

/** The name `createProject` gives the working directory's project when the caller names none. */
export function defaultNameFor(cwd: string): string {
  return defaultProjectName(initFolders(cwd).target);
}

function checkFoldersFree(registry: Registry, folders: readonly string[]): void {
  for (const folder of folders) {
    const owner = projectByFolder(registry, folder);
    if (owner !== undefined) {
      throw new HacopaError("project-exists", `${folder} already opens project "${owner.name}"`, {
        id: owner.id,
        name: owner.name,
        folder,
      });
    }
  }
}

function checkNameFree(registry: Registry, name: string): void {
  const other = projectByName(registry, name);
  if (other !== undefined) {
    throw new HacopaError(
      "name-taken",
      `a project named "${other.name}" exists; pass --name <name> to choose another name`,
      { name: other.name, id: other.id },
    );
  }
}

function newProjectId(): ProjectId {
  const id = Bun.randomUUIDv7();
  if (!isProjectId(id)) throw new HacopaError("unexpected", "a new project id is malformed");
  return id;
}

/**
 * Registers a new project for the working directory under the name `choose` picks from the registry.
 * The registry lock is held from the first check to the registry write, so of several processes in
 * one folder only the first creates anything. A crash before the write leaves a project folder that
 * the registry does not name, and nothing opens it.
 */
async function register(
  place: CallPlace,
  choose: (registry: Registry, target: string) => string,
): Promise<RegisteredFolder> {
  using lock = lockRegistry({ env: place.env });
  const { folder, target } = initFolders(place.cwd);
  const registry = lock.read();
  checkFoldersFree(registry, [folder, target]);
  const name = choose(registry, target);
  const id = newProjectId();
  const store = await createProjectDatabase({ id, name }, place.env);
  await store.close();
  const project = { id, name, folders: [target] };
  lock.write(withProject(registry, project));
  return { project, folder: target };
}

/** Creates a project for the working directory, named `name` or after the folder. */
export async function createProject(
  place: CallPlace & { readonly name?: string | undefined },
): Promise<RegisteredFolder> {
  const { name } = place;
  if (name !== undefined) checkProjectName(name);
  return register(place, (registry, target) => {
    const chosen = name ?? defaultProjectName(target);
    checkNameFree(registry, chosen);
    return chosen;
  });
}

const SUFFIX_TRIES = 100;

function randomLetters(count: number): string {
  return Array.from({ length: count }, () =>
    String.fromCharCode(97 + Math.floor(Math.random() * 26)),
  ).join("");
}

/**
 * Creates a project for the working directory named after the folder. When another project has that
 * name, the name gets a `-` and three random lowercase letters.
 */
async function createProjectForFolder(place: CallPlace): Promise<RegisteredFolder> {
  return register(place, (registry, target) => {
    const name = defaultProjectName(target);
    if (projectByName(registry, name) === undefined) return name;
    for (let tries = 0; tries < SUFFIX_TRIES; tries += 1) {
      const suffixed = `${name}-${randomLetters(3)}`;
      if (projectByName(registry, suffixed) === undefined) return suffixed;
    }
    throw new HacopaError("name-taken", `every name tried for "${name}" is taken`, { name });
  });
}

/** Makes the working directory open the named project. */
export function linkFolder(place: CallPlace & { readonly project: string }): RegisteredFolder {
  using lock = lockRegistry({ env: place.env });
  const { folder, target } = initFolders(place.cwd);
  const registry = lock.read();
  const project = named(registry, place.project);
  checkFoldersFree(registry, [folder, target]);
  const next = withFolder(registry, project.id, target);
  const linked = projectById(next, project.id);
  if (linked === undefined) throw new HacopaError("unexpected", "the linked project vanished");
  lock.write(next);
  return { project: toProject(linked), folder: target };
}

function realFolder(cwd: string): string | undefined {
  try {
    return canonicalFolder(cwd);
  } catch {
    return undefined;
  }
}

/**
 * The call's project: the one named by `--project`, else the one the working directory opens, else
 * the one the main checkout opens when the working directory is a linked worktree's root. A
 * subfolder does not open its parent's project.
 */
export function resolveProject(
  place: CallPlace & { readonly project?: string | undefined },
): Project {
  const registry = readRegistry({ env: place.env });
  if (place.project !== undefined) return named(registry, place.project);
  const folder = realFolder(place.cwd);
  if (folder !== undefined) {
    const own = projectByFolder(registry, folder);
    if (own !== undefined) return toProject(own);
    const main = mainCheckoutOf(folder);
    const shared = main === undefined ? undefined : projectByFolder(registry, main);
    if (shared !== undefined) return toProject(shared);
  }
  throw new HacopaError(
    "no-project",
    `no project opens ${folder ?? place.cwd}; run "hacopa init" to create one, ` +
      `"hacopa init --link <name>" to open an existing one here, or pass --project <name>; ` +
      knownProjects(registry),
    { projects: names(registry) },
  );
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof HacopaError && error.code === code;
}

/**
 * The project the working directory opens, as `resolveProject` finds it; a folder that opens none
 * gets a new project named after it, with a random suffix when that name is taken.
 */
export async function resolveOrCreateProject(place: CallPlace): Promise<Project> {
  try {
    return resolveProject(place);
  } catch (error) {
    if (!hasCode(error, "no-project")) throw error;
  }
  try {
    return (await createProjectForFolder(place)).project;
  } catch (error) {
    // Another process registered the folder between the lookup and the registry lock.
    if (hasCode(error, "project-exists")) return resolveProject(place);
    throw error;
  }
}

export async function openProject(project: Project, env: Env): Promise<ProjectHandle> {
  return handleFor(project.id, project.name, await openProjectDatabase(project.id, env));
}

/**
 * Renames the project in its database, then in the registry, under the registry lock. A stop between
 * the two writes leaves the registry's old name, which still opens the project, and the next rename
 * writes both. The project's folder keeps its id and does not move.
 */
export async function renameProject(
  handle: ProjectHandle,
  name: string,
  env: Env,
): Promise<Project> {
  checkProjectName(name);
  using lock = lockRegistry({ env });
  const next = withName(lock.read(), handle.id, name);
  await storeOf(handle).renameProject(name);
  lock.write(next);
  const renamed = projectById(next, handle.id);
  if (renamed === undefined) throw new HacopaError("unexpected", "the renamed project vanished");
  return toProject(renamed);
}

/** The project's id and name as its database holds them. */
export async function projectRecord(
  handle: ProjectHandle,
): Promise<{ readonly id: string; readonly name: string }> {
  const { id, name } = await storeOf(handle).getProject();
  return { id, name };
}
