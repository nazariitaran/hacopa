import { HacopaError } from "./errors.ts";
import { pageNotFound } from "./page.ts";
import { ticketNotFound } from "./ticket.ts";

/** What `<kind> open` opens in the TUI: a ticket by id, else a page, plan or milestone by name. */
export type OpenTarget =
  | { readonly kind: "ticket"; readonly id: number }
  | { readonly kind: "page" | "plan" | "milestone"; readonly name: string };

export type OpenKind = OpenTarget["kind"];

/** The refusal for a target the open project does not have, worded as its `show` command words it. */
export function openTargetNotFound(target: OpenTarget): HacopaError {
  switch (target.kind) {
    case "ticket":
      return ticketNotFound(target.id);
    case "page":
      return pageNotFound(target.name);
    default:
      return new HacopaError("not-found", `no ${target.kind} is named "${target.name}"`, {
        name: target.name,
      });
  }
}
