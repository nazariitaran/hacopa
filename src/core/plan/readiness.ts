import type { StatusCategory } from "../status.ts";

export const READINESS = ["done", "in-progress", "ready", "blocked"] as const;
export type Readiness = (typeof READINESS)[number];

/**
 * A complete ticket is done and a started one in progress; any other is blocked while one of its
 * dependencies is not complete, and ready otherwise.
 */
export function readinessOf(category: StatusCategory, dependenciesComplete: boolean): Readiness {
  if (category === "complete") return "done";
  if (category === "started") return "in-progress";
  return dependenciesComplete ? "ready" : "blocked";
}
