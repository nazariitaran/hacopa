import type {
  NewPlan,
  PlanChange,
  PlanContents,
  PlanDeletion,
  PlanRecord,
  PlanRename,
} from "../core/entities/plan.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// A plan is addressed by id. The store looks it, and every ticket id, title and milestone a filter
// it is given names, up in the same transaction as the write.

/** Every plan sorted by name ignoring case, each with the counts of the tickets it holds. */
export function listPlans(project: ProjectHandle): Promise<PlanRecord[]> {
  return storeOf(project).listPlans();
}

/**
 * The plan with what its layout reads: the tickets it holds and the outside tickets they depend on
 * directly, in rank order, and for each outside one whether its own dependencies are complete.
 */
export function getPlan(project: ProjectHandle, id: number): Promise<PlanContents> {
  return storeOf(project).getPlan(id);
}

export function createPlan(project: ProjectHandle, plan: NewPlan): Promise<PlanRecord> {
  return storeOf(project).createPlan(plan);
}

/**
 * What `change` gives replaces what the plan has, and the rest stays; a blank or null filter clears
 * it.
 * With `ifEtag`, a plan whose etag is another one is left as it is and the call fails with
 * `conflict`, even when nothing would change.
 */
export async function updatePlan(
  project: ProjectHandle,
  id: number,
  change: PlanChange,
  ifEtag?: string,
): Promise<PlanRecord> {
  return (await storeOf(project).updatePlan(id, change, ifEtag)).plan;
}

/** `ifEtag` works as for an update. */
export function renamePlan(
  project: ProjectHandle,
  id: number,
  newName: string,
  ifEtag?: string,
): Promise<PlanRename> {
  return storeOf(project).updatePlan(id, { name: newName }, ifEtag);
}

export function deletePlan(project: ProjectHandle, id: number): Promise<PlanDeletion> {
  return storeOf(project).deletePlan(id);
}
