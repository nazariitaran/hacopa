import type { TagRecord } from "../../core/entities/tag.ts";
import { deleteTag, listTags, renameTag } from "../../service/tags.ts";
import { changedText, columns, counted } from "../output.ts";
import type { Call, CommandOutput } from "../registry.ts";

function tagListText(tags: readonly TagRecord[]): string {
  if (tags.length === 0) return "no tags";
  return columns(tags.map((t) => [t.name, counted(t.tickets, "ticket")]));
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
      : `renamed tag ${rename.previousName} to ${rename.tag.name}\n${changedText("ticket", rename.changedTicketIds)}\n${changedText("plan", rename.changedPlanIds)}`;
  return { value: rename, text };
}

export async function tagDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deleteTag(call.resolvedProject(), call.arg("name"));
  return {
    value: deletion,
    text: `deleted tag ${deletion.deleted.name}\n${changedText("ticket", deletion.changedTicketIds)}`,
  };
}
