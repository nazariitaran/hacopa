import type {
  MilestoneChange,
  MilestoneDeletion,
  MilestoneRecord,
  MilestoneRename,
} from "../core/entities/milestone.ts";
import type { OrderPlace } from "../core/order.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// A milestone is addressed by id; a move target by id or by name, compared ignoring case. The store
// looks each up in the same transaction as the write.

/** Every milestone in order, each with its ticket counts. */
export function listMilestones(project: ProjectHandle): Promise<MilestoneRecord[]> {
  return storeOf(project).listMilestones();
}

export function getMilestone(project: ProjectHandle, id: number): Promise<MilestoneRecord> {
  return storeOf(project).getMilestone(id);
}

/** Adds the milestone at the end of the order. An empty or null date or description is none. */
export function createMilestone(
  project: ProjectHandle,
  name: string,
  date?: string | null,
  description?: string | null,
): Promise<MilestoneRecord> {
  return storeOf(project).createMilestone(name, date, description);
}

/**
 * Every ticket in the milestone shows the new name, and counts as edited. With `ifEtag`, a milestone
 * whose etag is another one is left as it is and the call fails with `conflict`.
 */
export function renameMilestone(
  project: ProjectHandle,
  id: number,
  newName: string,
  ifEtag?: string,
): Promise<MilestoneRename> {
  return storeOf(project).updateMilestone(id, { name: newName }, Date.now(), ifEtag);
}

/** Sets the date, or clears it when it is empty or null. `ifEtag` works as for a rename. */
export async function setMilestoneDate(
  project: ProjectHandle,
  id: number,
  date: string | null,
  ifEtag?: string,
): Promise<MilestoneRecord> {
  return (await storeOf(project).updateMilestone(id, { date }, Date.now(), ifEtag)).milestone;
}

/** Sets the description, or clears it when it is empty or null. `ifEtag` works as for a rename. */
export async function setMilestoneDescription(
  project: ProjectHandle,
  id: number,
  description: string | null,
  ifEtag?: string,
): Promise<MilestoneRecord> {
  return (await storeOf(project).updateMilestone(id, { description }, Date.now(), ifEtag))
    .milestone;
}

/**
 * Sets the fields the change gives in one write, checked against `ifEtag` even when none differs
 * from the stored one.
 */
export function updateMilestone(
  project: ProjectHandle,
  id: number,
  change: MilestoneChange,
  ifEtag?: string,
): Promise<MilestoneRename> {
  return storeOf(project).updateMilestone(id, change, Date.now(), ifEtag);
}

/** Places the milestone before or after `anchor`, and returns every milestone in the new order. */
export function moveMilestone(
  project: ProjectHandle,
  id: number,
  place: OrderPlace,
  anchor: number | string,
): Promise<MilestoneRecord[]> {
  return storeOf(project).moveMilestone(id, place, anchor);
}

/** Clears the milestone from every ticket in it, each an edit, and deletes it. */
export function deleteMilestone(project: ProjectHandle, id: number): Promise<MilestoneDeletion> {
  return storeOf(project).deleteMilestone(id, Date.now());
}
