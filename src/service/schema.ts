import { type ProjectHandle, storeOf } from "./handle.ts";

/**
 * Fails with `schema-version` when the project's database now has another version stamp than the
 * one this hacopa reads, as after an upgrade by another process. It only reads the stamp.
 */
export function checkProjectSchema(project: ProjectHandle): Promise<void> {
  return storeOf(project).checkSchemaVersion();
}
