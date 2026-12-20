import type { MilestoneRecord } from "../../core/entities/milestone.ts";
import {
  createMilestone,
  deleteMilestone,
  getMilestone,
  listMilestones,
  moveMilestone,
  renameMilestone,
  setMilestoneDate,
  setMilestoneDescription,
} from "../../service/milestones.ts";
import { changedText, columns } from "../output.ts";
import { placeFlags } from "../place.ts";
import { idArg, refId } from "../refs.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

function progress(milestone: MilestoneRecord): string {
  return `${milestone.complete}/${milestone.tickets}`;
}

function milestoneListText(milestones: readonly MilestoneRecord[]): string {
  if (milestones.length === 0) return "no milestones";
  return columns(milestones.map((m) => [m.id, m.name, m.date ?? "-", progress(m)]));
}

function milestoneText(milestone: MilestoneRecord): string {
  const fields = [
    `milestone ${milestone.name}`,
    `id        ${milestone.id}`,
    `date      ${milestone.date ?? "-"}`,
    `tickets   ${milestone.tickets}, ${milestone.complete} complete`,
    `etag      ${milestone.etag}`,
  ].join("\n");
  return milestone.description === null ? fields : `${fields}\n\n${milestone.description}`;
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
    idArg(call, "milestone"),
    call.arg("new name"),
    call.string("if-match"),
  );
  const text =
    rename.previousName === rename.milestone.name
      ? `milestone ${rename.milestone.name} already has that name: no change`
      : `renamed milestone ${rename.previousName} to ${rename.milestone.name}\n${changedText("ticket", rename.changedTicketIds)}\n${changedText("plan", rename.changedPlanIds)}`;
  return { value: rename, text };
}

export async function milestoneDate(call: Call): Promise<CommandOutput> {
  const milestone = await setMilestoneDate(
    call.resolvedProject(),
    idArg(call, "milestone"),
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
    idArg(call, "milestone"),
    call.arg("description"),
    call.string("if-match"),
  );
  const text =
    milestone.description === null
      ? `milestone ${milestone.name} has no description`
      : `milestone ${milestone.name} has a description`;
  return { value: milestone, text };
}

export function checkMilestoneId(line: CallLine): void {
  idArg(line, "milestone");
}

export function checkMilestoneMove(line: CallLine): void {
  idArg(line, "milestone");
  placeFlags(line);
}

export async function milestoneMove(call: Call): Promise<CommandOutput> {
  const [place, anchor] = placeFlags(call);
  const id = idArg(call, "milestone");
  return shownList(await moveMilestone(call.resolvedProject(), id, place, anchor));
}

export async function milestoneDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deleteMilestone(call.resolvedProject(), idArg(call, "milestone"));
  return {
    value: deletion,
    text: `deleted milestone ${deletion.deleted.name}\n${changedText("ticket", deletion.changedTicketIds)}`,
  };
}
