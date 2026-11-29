import type { MilestonePlace, MilestoneRecord } from "../core/milestone.ts";
import {
  createMilestone,
  deleteMilestone,
  getMilestone,
  listMilestones,
  moveMilestone,
  renameMilestone,
  setMilestoneDate,
  setMilestoneDescription,
} from "../service/milestones.ts";
import { usageError } from "./args.ts";
import { changedPlansText } from "./output.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

function tickets(count: number): string {
  return `${count} ${count === 1 ? "ticket" : "tickets"}`;
}

function progress(milestone: MilestoneRecord): string {
  return `${milestone.complete}/${milestone.tickets}`;
}

/** One line per milestone in order: name, date or `-`, then complete over all its tickets. */
export function milestoneListText(milestones: readonly MilestoneRecord[]): string {
  if (milestones.length === 0) return "no milestones";
  const nameWidth = Math.max(...milestones.map((m) => m.name.length));
  const dateWidth = Math.max(...milestones.map((m) => (m.date ?? "-").length));
  return milestones
    .map((m) =>
      [m.name.padEnd(nameWidth), (m.date ?? "-").padEnd(dateWidth), progress(m)].join("  "),
    )
    .join("\n");
}

/** The fields one per line, then the description as written. */
export function milestoneText(milestone: MilestoneRecord): string {
  const fields = [
    `milestone ${milestone.name}`,
    `date      ${milestone.date ?? "-"}`,
    `tickets   ${milestone.tickets}, ${milestone.complete} complete`,
    `etag      ${milestone.etag}`,
  ].join("\n");
  return milestone.description === null ? fields : `${fields}\n\n${milestone.description}`;
}

function changed(ticketIds: readonly number[], planIds: readonly number[]): string {
  const changedTickets =
    ticketIds.length === 0
      ? "no ticket changed"
      : `${tickets(ticketIds.length)} changed: ${ticketIds.join(", ")}`;
  return `${changedTickets}\n${changedPlansText(planIds)}`;
}

function shownList(milestones: MilestoneRecord[]): CommandOutput {
  return { value: milestones, text: milestoneListText(milestones) };
}

export async function milestoneList(call: Call): Promise<CommandOutput> {
  return shownList(await listMilestones(call.resolvedProject()));
}

export async function milestoneShow(call: Call): Promise<CommandOutput> {
  const milestone = await getMilestone(call.resolvedProject(), call.arg("name"));
  return { value: milestone, text: milestoneText(milestone) };
}

export async function milestoneCreate(call: Call): Promise<CommandOutput> {
  const milestone = await createMilestone(
    call.resolvedProject(),
    call.arg("name"),
    call.string("date"),
    call.string("description"),
  );
  const date = milestone.date === null ? "" : ` (${milestone.date})`;
  return { value: milestone, text: `created milestone ${milestone.name}${date}` };
}

export async function milestoneRename(call: Call): Promise<CommandOutput> {
  const rename = await renameMilestone(
    call.resolvedProject(),
    call.arg("name"),
    call.arg("new name"),
    call.string("if-etag"),
  );
  const text =
    rename.previousName === rename.milestone.name
      ? `milestone ${rename.milestone.name} already has that name: no change`
      : `renamed milestone ${rename.previousName} to ${rename.milestone.name}\n${changed(rename.changedTicketIds, rename.changedPlanIds)}`;
  return { value: rename, text };
}

export async function milestoneDate(call: Call): Promise<CommandOutput> {
  const milestone = await setMilestoneDate(
    call.resolvedProject(),
    call.arg("name"),
    call.arg("date"),
    call.string("if-etag"),
  );
  const text =
    milestone.date === null
      ? `milestone ${milestone.name} has no date`
      : `milestone ${milestone.name} is dated ${milestone.date}`;
  return { value: milestone, text };
}

export async function milestoneDescribe(call: Call): Promise<CommandOutput> {
  const milestone = await setMilestoneDescription(
    call.resolvedProject(),
    call.arg("name"),
    call.arg("description"),
    call.string("if-etag"),
  );
  const text =
    milestone.description === null
      ? `milestone ${milestone.name} has no description`
      : `milestone ${milestone.name} has a description`;
  return { value: milestone, text };
}

const MOVE_FLAGS = ["--before", "--after"];

/** Exactly one of `--before <name>` and `--after <name>`. */
function milestonePlace(line: CallLine): [MilestonePlace, string] {
  const before = line.string("before");
  const after = line.string("after");
  if ((before === undefined) === (after === undefined)) {
    throw usageError(`give exactly one of ${MOVE_FLAGS.join(", ")}`, ["milestone", "move"], {
      flags: MOVE_FLAGS,
    });
  }
  return before === undefined ? ["after", after ?? ""] : ["before", before];
}

export function checkMilestoneMove(line: CallLine): void {
  milestonePlace(line);
}

export async function milestoneMove(call: Call): Promise<CommandOutput> {
  const [place, anchor] = milestonePlace(call);
  return shownList(await moveMilestone(call.resolvedProject(), call.arg("name"), place, anchor));
}

export async function milestoneDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deleteMilestone(call.resolvedProject(), call.arg("name"));
  return {
    value: deletion,
    text: `deleted milestone ${deletion.deleted.name}\n${changed(deletion.changedTicketIds, deletion.changedPlanIds)}`,
  };
}
