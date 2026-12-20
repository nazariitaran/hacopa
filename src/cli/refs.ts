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

/**
 * The `<id>` argument of a command that changes a thing. It is a usage error when it is not a
 * positive whole number, so a name fails before the project opens; its value is not echoed.
 */
export function idArg(line: CallLine, command: string, kind: string): number {
  const id = parsedId(line.arg("id"));
  if (id === undefined) {
    throw usageError(`<id> is a ${kind} id, a positive whole number`, command.split(" "), {
      argument: "id",
    });
  }
  return id;
}

/** Every thing of the kind, with the name a reference addresses it by. */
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
      return (await listPages(project, undefined, true)).map((page) => ({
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

/** The id of the page at `path`, a flag's or a comment's page, which is never read as an id. */
export async function pageIdAt(project: ProjectHandle, path: string): Promise<number> {
  return resolveOpenTarget({ kind: "page", name: path }, await refCandidates(project, "page")).id;
}

/**
 * The id of the thing a read command's `<ref>` addresses: an id as given, which the read itself
 * checks, or the id of the thing with that name (a ticket's title, a page's path).
 */
export async function refId(project: ProjectHandle, kind: OpenKind, ref: string): Promise<number> {
  const target = openTarget(kind, ref);
  if ("id" in target) return target.id;
  return resolveOpenTarget(target, await refCandidates(project, kind)).id;
}
