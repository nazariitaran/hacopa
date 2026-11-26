import type {
  NewPlan,
  PlanChange,
  PlanContents,
  PlanDeletion,
  PlanRecord,
  PlanRename,
} from "../core/plan/record.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// Plans are addressed by name, compared ignoring case. The store looks the plan, and every ticket
// and milestone a list names, up in the same transaction as the write.

/** Every plan sorted by name ignoring case, each with the counts of the tickets it holds. */
export function listPlans(project: ProjectHandle): Promise<PlanRecord[]> {
  return storeOf(project).listPlans();
}

/**
 * The plan with what its layout reads: the tickets it holds and the outside tickets they depend on
 * directly, in rank order, and for each outside one whether its own dependencies are complete.
 */
export function getPlan(project: ProjectHandle, name: string): Promise<PlanContents> {
  return storeOf(project).getPlan(name);
}

export function createPlan(project: ProjectHandle, plan: NewPlan): Promise<PlanRecord> {
  return storeOf(project).createPlan(plan);
}

/**
 * A list given replaces that list and the others stay; the name and the lanes change when given.
 * With `ifEtag`, a plan whose etag is another one is left as it is and the call fails with
 * `conflict`, even when nothing would change.
 */
export async function updatePlan(
  project: ProjectHandle,
  name: string,
  change: PlanChange,
  ifEtag?: string,
): Promise<PlanRecord> {
  return (await storeOf(project).updatePlan(name, change, ifEtag)).plan;
}

/** `ifEtag` works as for an update. */
export function renamePlan(
  project: ProjectHandle,
  name: string,
  newName: string,
  ifEtag?: string,
): Promise<PlanRename> {
  return storeOf(project).updatePlan(name, { name: newName }, ifEtag);
}

export function deletePlan(project: ProjectHandle, name: string): Promise<PlanDeletion> {
  return storeOf(project).deletePlan(name);
}
