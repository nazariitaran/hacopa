import type { StartupPage } from "../core/project.ts";
import type { TicketPlace } from "../core/rank.ts";
import type { StoredProjectSettings } from "../core/settings.ts";
import type { StatusPlace, StatusRecord, StatusRemoval } from "../core/status.ts";
import type { TagDeletion, TagRecord, TagRename } from "../core/tag.ts";
import type {
  NewTicket,
  TicketChange,
  TicketDeletion,
  TicketFilter,
  TicketRecord,
} from "../core/ticket.ts";

/** The project's own record, as its database holds it. */
export interface ProjectRecord {
  readonly id: string;
  readonly name: string;
}

/**
 * One project's storage. Every method returns a promise, so a provider that is not in-process can
 * stand behind it. Callers are services. A provider enforces the core rules that the contract suite
 * checks, such as a non-empty project name, and refuses a write that breaks one.
 *
 * A status is addressed by name, compared ignoring case, and looked up in the same transaction as
 * the write, so a rename by another process cannot send the write to another status.
 */
export interface Store {
  getProject(): Promise<ProjectRecord>;
  renameProject(name: string): Promise<ProjectRecord>;

  /**
   * Fails with `schema-version` when the open database's version stamp is not the one this code
   * reads, as after another hacopa changed the file. It reads nothing else and writes nothing.
   */
  checkSchemaVersion(): Promise<void>;

  /** Every status, in order. */
  listStatuses(): Promise<StatusRecord[]>;
  /** Adds a status at the end of the order. */
  addStatus(name: string, category: string): Promise<StatusRecord>;
  renameStatus(name: string, newName: string): Promise<StatusRecord>;
  /** Places the status before or after `anchor`, and returns every status in the new order. */
  moveStatus(name: string, place: StatusPlace, anchor: string): Promise<StatusRecord[]>;
  /**
   * Moves the status's tickets to `moveTo`, or to Backlog when it is not given, and removes the
   * status, in one transaction. Each moved ticket gets a new etag and is updated at `now`, as an
   * update sets the time.
   */
  removeStatus(name: string, now: number, moveTo?: string): Promise<StatusRemoval>;
  /** Makes the status the one new tickets start in, and takes the flag off the one that had it. */
  setStartingStatus(name: string): Promise<StatusRecord>;

  /**
   * Adds a ticket at the end of the order, with the next id, created and updated at `now`. Without a
   * status it gets the starting status. A tag is created the first time a ticket uses it. A
   * dependency on an id that is no ticket is refused with `validation`.
   */
  createTicket(ticket: NewTicket, now: number): Promise<TicketRecord>;
  getTicket(id: number): Promise<TicketRecord>;
  /** The tickets that match every filter given, in rank order. */
  listTickets(filter?: TicketFilter): Promise<TicketRecord[]>;
  /**
   * Changes the fields `change` names and gives the ticket a new etag, in one statement that checks
   * the etag the change was based on: `ifEtag` when given, so a ticket with another etag fails with
   * `conflict`. `updated` becomes `now`, or a millisecond after its last value when that is later. A
   * tag that no ticket uses any more is deleted.
   *
   * New dependencies are checked against the graph read in the same transaction: the ticket itself,
   * an id that is no ticket and a cycle are refused with `validation` and `details.rule`
   * `self-dependency`, `unknown-dependency` or `cycle`, as `checkDependencies` in `core` does.
   */
  updateTicket(
    id: number,
    change: TicketChange,
    now: number,
    ifEtag?: string,
  ): Promise<TicketRecord>;
  /**
   * Deletes the ticket, and every tag that no ticket uses any more. Each ticket whose `dependsOn`
   * named it gets a new etag and is updated at `now`, as an update sets the time.
   */
  deleteTicket(id: number, now: number): Promise<TicketDeletion>;

  /**
   * Places the ticket before or after another one, or at the top or the bottom, and returns it. Only
   * its rank changes, so its etag and `updated` stay. A ticket already in that place is left as it
   * is. Placing a ticket next to itself, or next to a ticket that does not exist, is refused.
   */
  moveTicket(id: number, place: TicketPlace): Promise<TicketRecord>;

  /** Every tag with the number of tickets that have it, sorted by name ignoring case. */
  listTags(): Promise<TagRecord[]>;
  /**
   * Renames the tag `name` addresses, ignoring case, looked up in the write's transaction. A name
   * another tag has, ignoring case, is refused with `name-taken`. Every ticket that has the tag gets
   * a new etag and is updated at `now`. A new name equal to the current one changes nothing.
   */
  renameTag(name: string, newName: string, now: number): Promise<TagRename>;
  /**
   * Takes the tag off every ticket that has it and deletes it. Each such ticket gets a new etag and
   * is updated at `now`.
   */
  deleteTag(name: string, now: number): Promise<TagDeletion>;

  // Project settings. The name is `renameProject`. A setting given `undefined` is removed, so its
  // default applies. A write changes its own row and reads no other.
  getProjectSettings(): Promise<StoredProjectSettings>;
  setStartupPage(page: StartupPage | undefined): Promise<void>;
  setProjectTheme(theme: string | undefined): Promise<void>;

  close(): Promise<void>;
}
