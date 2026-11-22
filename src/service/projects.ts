import { HacopaError } from "../core/errors.ts";
import { isProjectId, type ProjectId } from "../core/ids.ts";
import { projectByName, readRegistry } from "../store/registry.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** Names are compared ignoring case. An unknown name is `not-found`, listing the names. */
export function findProjectIdByName(name: string, env: Env): ProjectId {
  const registry = readRegistry({ env });
  const project = projectByName(registry, name);
  if (project !== undefined && isProjectId(project.id)) return project.id;
  const names = registry.projects.map((p) => p.name);
  const known = names.length === 0 ? "there are no projects" : `the projects: ${names.join(", ")}`;
  throw new HacopaError("not-found", `no project is named "${name}"; ${known}`, {
    name,
    projects: names,
  });
}
