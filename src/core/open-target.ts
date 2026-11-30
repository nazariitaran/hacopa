import { HacopaError } from "./errors.ts";
import { PATH_SEPARATOR } from "./folder.ts";
import { milestoneNotFound } from "./milestone.ts";
import { sameName } from "./names.ts";
import { pageNotFound } from "./page.ts";
import { planNotFound } from "./plan/record.ts";
import { ticketNotFound } from "./ticket.ts";

export type OpenKind = "ticket" | "page" | "plan" | "milestone";

/**
 * What `<kind> open` opens in the TUI: a thing by id, or by name. A ticket's name is its title and a
 * page's is its path, the folder path before its name.
 */
export type OpenTarget = { readonly kind: OpenKind } & (
  | { readonly id: number }
  | { readonly name: string }
);

/** A thing `<kind> open` can address, with the name it is addressed by. */
export interface OpenCandidate {
  readonly id: number;
  readonly name: string;
}

const ID = /^[1-9][0-9]*$/;

/**
 * The target an open command's argument addresses: digits are an id, anything else a name. The shell
 * drops the double quotes a name is written in, so a name of digits only is written with the quotes
 * kept, as `'"2026"'`, and they are dropped here; quotes around anything else are part of the name.
 */
export function openTarget(kind: OpenKind, ref: string): OpenTarget {
  const quoted = ref.length >= 2 && ref.startsWith('"') && ref.endsWith('"');
  if (quoted && ID.test(ref.slice(1, -1))) return { kind, name: ref.slice(1, -1) };
  const id = Number(ref);
  return ID.test(ref) && Number.isSafeInteger(id) ? { kind, id } : { kind, name: ref };
}

/** The path a page is opened by: its folder's path, then its name. */
export function pagePath(page: { readonly name: string; readonly folder: string | null }): string {
  return page.folder === null ? page.name : `${page.folder}${PATH_SEPARATOR}${page.name}`;
}

/** The thing `target` addresses among `candidates`, which hold every thing of its kind. */
export function resolveOpenTarget(
  target: OpenTarget,
  candidates: readonly OpenCandidate[],
): OpenCandidate {
  if ("id" in target) {
    const found = candidates.find((each) => each.id === target.id);
    if (found !== undefined) return found;
    throw idNotFound(target.kind, target.id);
  }
  const found = candidates.filter((each) => sameName(each.name, target.name));
  const [first] = found;
  if (first !== undefined && found.length === 1) return first;
  if (first !== undefined) throw sameTitle(found.map((each) => each.id));
  throw nameNotFound(target.kind, target.name, candidates);
}

function idNotFound(kind: OpenKind, id: number): HacopaError {
  switch (kind) {
    case "ticket":
      return ticketNotFound(id);
    case "page":
      return pageNotFound(id);
    case "plan":
      return planNotFound(id);
    case "milestone":
      return milestoneNotFound(id);
  }
}

function nameNotFound(
  kind: OpenKind,
  name: string,
  candidates: readonly OpenCandidate[],
): HacopaError {
  switch (kind) {
    case "ticket":
      return new HacopaError("not-found", "no ticket has that title");
    case "page":
      return pageNotAt(name, candidates);
    default: {
      const names = candidates.map((each) => each.name);
      const known =
        names.length === 0 ? `there are no ${kind}s` : `the ${kind}s: ${names.join(", ")}`;
      return new HacopaError("not-found", `no ${kind} is named "${name}"; ${known}`, {
        name,
        [`${kind}s`]: names,
      });
    }
  }
}

const lastPart = (path: string) => path.slice(path.lastIndexOf(PATH_SEPARATOR) + 1);

/** A nested page given by its name alone is not found, so the refusal names the path to use. */
function pageNotAt(path: string, pages: readonly OpenCandidate[]): HacopaError {
  const name = lastPart(path);
  const named = pages.find((page) => sameName(lastPart(page.name), name));
  const hint = named === undefined ? "" : `; a page of that name is at "${named.name}"`;
  return new HacopaError("not-found", `no page is at "${path}"${hint}`, { path });
}

// Only ticket titles repeat: page paths and plan and milestone names are unique.
function sameTitle(ids: readonly number[]): HacopaError {
  const list = ids.map((id) => `#${id}`).join(", ");
  return new HacopaError(
    "validation",
    `${ids.length} tickets have that title, ${list}; open one by its id`,
    { rule: "ambiguous-title", ids: [...ids] },
  );
}
