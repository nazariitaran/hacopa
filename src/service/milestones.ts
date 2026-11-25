import type {
  MilestoneDeletion,
  MilestonePlace,
  MilestoneRecord,
  MilestoneRename,
} from "../core/milestone.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// Milestones are addressed by name, compared ignoring case. The store looks a name up in the same
// transaction as the write.

/** Every milestone in order, each with its ticket counts. */
export function listMilestones(project: ProjectHandle): Promise<MilestoneRecord[]> {
  return storeOf(project).listMilestones();
}

export function getMilestone(project: ProjectHandle, name: string): Promise<MilestoneRecord> {
  return storeOf(project).getMilestone(name);
}

/** Adds the milestone at the end of the order. An empty or null date is none. */
export function createMilestone(
  project: ProjectHandle,
  name: string,
  date?: string | null,
): Promise<MilestoneRecord> {
  return storeOf(project).createMilestone(name, date);
}

/** Every ticket in the milestone shows the new name, and counts as edited. */
export function renameMilestone(
  project: ProjectHandle,
  name: string,
  newName: string,
): Promise<MilestoneRename> {
  return storeOf(project).renameMilestone(name, newName, Date.now());
}

/** Sets the date, or clears it when it is empty or null. */
export function setMilestoneDate(
  project: ProjectHandle,
  name: string,
  date: string | null,
): Promise<MilestoneRecord> {
  return storeOf(project).setMilestoneDate(name, date);
}

/** Places the milestone before or after `anchor`, and returns every milestone in the new order. */
export function moveMilestone(
  project: ProjectHandle,
  name: string,
  place: MilestonePlace,
  anchor: string,
): Promise<MilestoneRecord[]> {
  return storeOf(project).moveMilestone(name, place, anchor);
}

/** Clears the milestone from every ticket in it, each an edit, and deletes it. */
export function deleteMilestone(project: ProjectHandle, name: string): Promise<MilestoneDeletion> {
  return storeOf(project).deleteMilestone(name, Date.now());
}
