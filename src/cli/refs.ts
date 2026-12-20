import { pagePath } from "../core/doc-path.ts";
import {
  type OpenCandidate,
  type OpenKind,
  openTarget,
  resolveOpenTarget,
} from "../core/open-target.ts";
import type { ProjectHandle } from "../service/projects.ts";
import { usageError } from "./args.ts";
import type { CallLine } from "./registry.ts";

const ID = /^[1-9][0-9]*$/;

export function parsedId(text: string): number | undefined {
  const id = Number(text);
  return ID.test(text) && Number.isSafeInteger(id) ? id : undefined;
}

/** A name is a usage error before the project opens; its value is not echoed. */
export function idArg(line: CallLine, kind: string, name = "id"): number {
  const id = parsedId(line.arg(name));
  if (id === undefined) {
    throw usageError(`<${name}> is a ${kind} id, a positive whole number`, line.commandPath, {
      argument: name,
    });
  }
  return id;
}

export async function refCandidates(
  project: ProjectHandle,
  kind: OpenKind,
): Promise<OpenCandidate[]> {
  switch (kind) {
    case "ticket": {
      const { listTickets } = await import("../service/tickets.ts");
      return (await listTickets(project)).map(({ id, title }) => ({ id, name: title }));
    }
    case "page": {
      const { listPages } = await import("../service/pages.ts");
      return (await listPages(project, { includeArchived: true })).map((page) => ({
        id: page.id,
        name: pagePath(page),
      }));
    }
    case "plan": {
      const { listPlans } = await import("../service/plans.ts");
      return listPlans(project);
    }
    case "milestone": {
      const { listMilestones } = await import("../service/milestones.ts");
      return listMilestones(project);
    }
  }
}

/** `path` is never read as an id, even when it is all digits. */
export async function pageIdAt(project: ProjectHandle, path: string): Promise<number> {
  return resolveOpenTarget({ kind: "page", name: path }, await refCandidates(project, "page")).id;
}

/** An id is returned as given: the read itself checks that it exists. */
export async function refId(project: ProjectHandle, kind: OpenKind, ref: string): Promise<number> {
  const target = openTarget(kind, ref);
  if ("id" in target) return target.id;
  return resolveOpenTarget(target, await refCandidates(project, kind)).id;
}
