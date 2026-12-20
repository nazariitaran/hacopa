import type { TagRecord } from "../core/entities/tag.ts";
import { deleteTag, listTags, renameTag } from "../service/tags.ts";
import { changedPlansText } from "./output.ts";
import type { Call, CommandOutput } from "./registry.ts";

function tickets(count: number): string {
  return `${count} ${count === 1 ? "ticket" : "tickets"}`;
}

/** One line per tag: its name and how many tickets have it. */
export function tagListText(tags: readonly TagRecord[]): string {
  if (tags.length === 0) return "no tags";
  const width = Math.max(...tags.map((t) => t.name.length));
  return tags.map((t) => `${t.name.padEnd(width)}  ${tickets(t.tickets)}`).join("\n");
}

function changed(ids: readonly number[]): string {
  return ids.length === 0
    ? "no ticket changed"
    : `${tickets(ids.length)} changed: ${ids.join(", ")}`;
}

export async function tagList(call: Call): Promise<CommandOutput> {
  const tags = await listTags(call.resolvedProject());
  return { value: tags, text: tagListText(tags) };
}

export async function tagRename(call: Call): Promise<CommandOutput> {
  const rename = await renameTag(call.resolvedProject(), call.arg("name"), call.arg("new name"));
  const text =
    rename.previousName === rename.tag.name
      ? `tag ${rename.tag.name} already has that name: no change`
      : `renamed tag ${rename.previousName} to ${rename.tag.name}\n${changed(rename.changedTicketIds)}\n${changedPlansText(rename.changedPlanIds)}`;
  return { value: rename, text };
}

export async function tagDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deleteTag(call.resolvedProject(), call.arg("name"));
  return {
    value: deletion,
    text: `deleted tag ${deletion.deleted.name}\n${changed(deletion.changedTicketIds)}`,
  };
}
