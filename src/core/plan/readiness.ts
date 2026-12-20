import type { StatusCategory } from "../entities/status.ts";
import type { IconName } from "../icons.ts";

export const READINESS = ["done", "in-progress", "ready", "blocked"] as const;
export type Readiness = (typeof READINESS)[number];

/** Done and in progress share the status icons; `check` and the unstarted circle mean one thing. */
export const READINESS_ICONS: { readonly [K in Readiness]: IconName } = {
  done: "statusComplete",
  "in-progress": "statusStarted",
  ready: "ready",
  blocked: "blocked",
};

export function readinessOf(category: StatusCategory, dependenciesComplete: boolean): Readiness {
  if (category === "complete") return "done";
  if (category === "started") return "in-progress";
  return dependenciesComplete ? "ready" : "blocked";
}
