import type { TagDeletion, TagRecord, TagRename } from "../core/entities/tag.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// Tags are addressed by name, compared ignoring case. The store looks a name up in the same
// transaction as the write.

export function listTags(project: ProjectHandle): Promise<TagRecord[]> {
  return storeOf(project).listTags();
}

/** Every ticket that has the tag shows the new name, and counts as edited. */
export function renameTag(
  project: ProjectHandle,
  name: string,
  newName: string,
): Promise<TagRename> {
  return storeOf(project).renameTag(name, newName, Date.now());
}

/** Takes the tag off every ticket that has it, each an edit, and deletes it. */
export function deleteTag(project: ProjectHandle, name: string): Promise<TagDeletion> {
  return storeOf(project).deleteTag(name, Date.now());
}
