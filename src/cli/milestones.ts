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
import { idArg, refId } from "./refs.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

function tickets(count: number): string {
  return `${count} ${count === 1 ? "ticket" : "tickets"}`;
}

function progress(milestone: MilestoneRecord): string {
  return `${milestone.complete}/${milestone.tickets}`;
}

/** One line per milestone in order: id, name, date or `-`, then complete over all its tickets. */
export function milestoneListText(milestones: readonly MilestoneRecord[]): string {
  if (milestones.length === 0) return "no milestones";
  const idWidth = Math.max(...milestones.map((m) => String(m.id).length));
  const nameWidth = Math.max(...milestones.map((m) => m.name.length));
  const dateWidth = Math.max(...milestones.map((m) => (m.date ?? "-").length));
  return milestones
    .map((m) =>
      [
        String(m.id).padStart(idWidth),
        m.name.padEnd(nameWidth),
        (m.date ?? "-").padEnd(dateWidth),
        progress(m),
      ].join("  "),
    )
    .join("\n");
}

/** The fields one per line, then the description as written. */
export function milestoneText(milestone: MilestoneRecord): string {
  const fields = [
    `milestone ${milestone.name}`,
    `id        ${milestone.id}`,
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
  const project = call.resolvedProject();
  const milestone = await getMilestone(project, await refId(project, "milestone", call.arg("ref")));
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
  return {
    value: milestone,
    text: `created milestone ${milestone.id}: ${milestone.name}${date}`,
  };
}

export async function milestoneRename(call: Call): Promise<CommandOutput> {
  const rename = await renameMilestone(
    call.resolvedProject(),
    idArg(call, "milestone rename", "milestone"),
    call.arg("new name"),
    call.string("if-match"),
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
    idArg(call, "milestone date", "milestone"),
    call.arg("date"),
    call.string("if-match"),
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
    idArg(call, "milestone describe", "milestone"),
    call.arg("description"),
    call.string("if-match"),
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

export function checkMilestoneId(line: CallLine, command: string): void {
  idArg(line, command, "milestone");
}

export function checkMilestoneMove(line: CallLine): void {
  idArg(line, "milestone move", "milestone");
  milestonePlace(line);
}

export async function milestoneMove(call: Call): Promise<CommandOutput> {
  const [place, anchor] = milestonePlace(call);
  const id = idArg(call, "milestone move", "milestone");
  return shownList(await moveMilestone(call.resolvedProject(), id, place, anchor));
}

export async function milestoneDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deleteMilestone(
    call.resolvedProject(),
    idArg(call, "milestone delete", "milestone"),
  );
  return {
    value: deletion,
    text: `deleted milestone ${deletion.deleted.name}\n${changed(deletion.changedTicketIds, deletion.changedPlanIds)}`,
  };
}
