// Plans for the layout, geometry and painter tests and their speed checks: a believable 60-ticket
// plan and a generated 1,000-ticket one. Tickets are listed in rank order.

import type { StatusCategory } from "../../src/core/entities/status.ts";
import type { PlanTicket } from "../../src/core/plan/lanes.ts";
import { generator } from "./tickets.ts";

export function planTicket(id: number, fields: Partial<Omit<PlanTicket, "id">> = {}): PlanTicket {
  return {
    id,
    title: `Ticket ${id}`,
    category: "unstarted",
    assignee: null,
    milestone: null,
    tags: [],
    dependsOn: [],
    ...fields,
  };
}

type Row = readonly [
  code: string,
  title: string,
  tag: string,
  assignee: string,
  category: StatusCategory,
  dependsOn?: readonly string[],
];

/** Shipping v1 of a mobile app. A ticket only waits for tickets listed before it. */
const BIG: readonly Row[] = [
  ["D-1", "User research synthesis", "design", "maya", "complete"],
  ["D-2", "Onboarding flow wireframes", "design", "maya", "complete", ["D-1"]],
  ["D-3", "Visual design system", "design", "leo", "complete", ["D-1"]],
  ["D-4", "Onboarding hi-fi screens", "design", "maya", "started", ["D-2", "D-3"]],
  ["D-5", "Checkout hi-fi screens", "design", "leo", "unstarted", ["D-3"]],
  ["I-1", "Provision staging cluster", "infra", "sam", "complete"],
  ["I-2", "CI pipeline for mobile builds", "infra", "sam", "complete"],
  ["I-3", "Postgres with backups", "infra", "sam", "started", ["I-1"]],
  ["I-4", "Production cluster", "infra", "sam", "unstarted", ["I-1"]],
  ["I-5", "Observability: logs and alerts", "infra", "ana", "unstarted", ["I-4"]],
  ["B-1", "Auth service", "backend", "ana", "complete", ["I-1"]],
  ["B-2", "User profile API", "backend", "ana", "started", ["B-1", "I-3"]],
  ["B-3", "Catalog API", "backend", "raj", "started", ["I-3"]],
  ["B-4", "Payments integration", "backend", "raj", "unstarted", ["B-1"]],
  ["B-5", "Orders API", "backend", "raj", "unstarted", ["B-3", "B-4"]],
  ["B-6", "Push notifications", "backend", "ana", "unstarted", ["B-2"]],
  ["F-1", "App shell and navigation", "frontend", "kim", "complete", ["I-2"]],
  ["F-2", "Design system components", "frontend", "kim", "started", ["D-3", "F-1"]],
  ["F-3", "Onboarding screens", "frontend", "tom", "unstarted", ["D-4", "F-2", "B-2"]],
  ["F-4", "Catalog browsing", "frontend", "tom", "unstarted", ["F-2", "B-3"]],
  ["F-5", "Checkout", "frontend", "kim", "unstarted", ["D-5", "F-4", "B-5"]],
  ["F-6", "Notification settings", "frontend", "tom", "unstarted", ["B-6", "F-2"]],
  ["Q-1", "Test plan", "qa", "eve", "complete"],
  ["Q-2", "E2E suite: onboarding", "qa", "eve", "unstarted", ["Q-1", "F-3"]],
  ["Q-3", "E2E suite: checkout", "qa", "eve", "unstarted", ["Q-1", "F-5"]],
  ["Q-4", "Load test the Orders API", "qa", "raj", "unstarted", ["B-5", "I-4"]],
  ["L-1", "App store listing", "launch", "maya", "unstarted", ["D-4"]],
  ["L-2", "Beta release", "launch", "kim", "unstarted", ["Q-2", "Q-3", "I-5"]],
  ["A-1", "Event tracking schema", "analytics", "noor", "complete"],
  ["A-2", "Analytics pipeline", "analytics", "noor", "started", ["A-1", "I-3"]],
  ["A-3", "Funnel dashboard", "analytics", "noor", "unstarted", ["A-2", "F-3"]],
  ["A-4", "Checkout conversion report", "analytics", "noor", "unstarted", ["A-2", "F-5"]],
  ["A-5", "Recommendation model v0", "analytics", "zed", "unstarted", ["A-2", "B-3"]],
  ["S-1", "Threat model", "security", "ivy", "complete", ["D-1"]],
  ["S-2", "Secrets management", "security", "ivy", "complete", ["I-1"]],
  ["S-3", "Auth penetration test", "security", "ivy", "unstarted", ["B-1", "S-1"]],
  ["S-4", "PCI review of payments", "security", "ivy", "unstarted", ["B-4", "S-1"]],
  ["S-5", "Dependency audit in CI", "security", "ivy", "started", ["I-2"]],
  ["S-6", "Security sign-off", "security", "ivy", "unstarted", ["S-3", "S-4", "S-5"]],
  ["M-1", "Positioning and messaging", "marketing", "omar", "complete", ["D-1"]],
  ["M-2", "Landing page", "marketing", "omar", "started", ["M-1", "D-3"]],
  ["M-3", "Launch email campaign", "marketing", "omar", "unstarted", ["M-2", "L-1"]],
  ["M-4", "Press kit", "marketing", "omar", "unstarted", ["M-1", "D-4"]],
  ["M-5", "Launch day social plan", "marketing", "omar", "unstarted", ["M-3", "M-4"]],
  ["H-1", "Help centre structure", "help", "pia", "complete"],
  ["H-2", "Onboarding help articles", "help", "pia", "unstarted", ["H-1", "F-3"]],
  ["H-3", "Checkout help articles", "help", "pia", "unstarted", ["H-1", "F-5"]],
  ["H-4", "Support macros and triage", "help", "pia", "unstarted", ["H-2", "H-3"]],
  ["B-7", "Recommendations API", "backend", "raj", "unstarted", ["A-5", "B-3"]],
  ["B-8", "Rate limiting", "backend", "ana", "unstarted", ["B-1", "I-4"]],
  ["F-7", "Recommendations carousel", "frontend", "tom", "unstarted", ["B-7", "F-4"]],
  ["F-8", "Accessibility pass", "frontend", "kim", "unstarted", ["F-3", "F-5"]],
  ["I-6", "CDN and image resizing", "infra", "sam", "unstarted", ["I-4"]],
  ["I-7", "Disaster recovery drill", "infra", "sam", "unstarted", ["I-3", "I-5"]],
  ["Q-5", "Accessibility audit", "qa", "eve", "unstarted", ["F-8"]],
  ["Q-6", "Security regression suite", "qa", "eve", "unstarted", ["S-3", "Q-1"]],
  ["D-6", "Empty and error states", "design", "leo", "unstarted", ["D-4", "D-5"]],
  ["L-4", "Go/no-go review", "launch", "kim", "unstarted", ["L-2", "S-6", "Q-5", "I-7"]],
  [
    "L-3",
    "Public launch",
    "launch",
    "kim",
    "unstarted",
    ["L-1", "L-2", "Q-4", "L-4", "M-5", "H-4"],
  ],
  ["L-5", "Post-launch retro", "launch", "maya", "unstarted", ["L-3", "A-3", "A-4"]],
];

/** 60 tickets by 13 assignees, numbered 1 to 60 in the order listed, each tagged with its area. */
export const PLAN_BIG: readonly PlanTicket[] = (() => {
  const ids = new Map(BIG.map(([code], index) => [code, index + 1]));
  return BIG.map(([code, title, tag, assignee, category, dependsOn = []]) =>
    planTicket(ids.get(code) ?? 0, {
      title,
      tags: [tag],
      assignee,
      category,
      dependsOn: dependsOn.map((dep) => ids.get(dep) ?? 0).sort((a, b) => a - b),
    }),
  );
})();

export const GENERATED_ASSIGNEES = ["ada", "bo", "cy", "di", "ed", "flo", "gus", "hal"] as const;
const CATEGORIES: readonly StatusCategory[] = ["backlog", "unstarted", "started", "complete"];

/**
 * 1,000 tickets in 40 steps of 25, over 8 assignees, with 3,000 dependencies. Each ticket after the
 * first step waits for one in the step before it, so it lands in its own step, and the other
 * dependencies go to tickets in any earlier step.
 */
export function generatedPlan(seed = 7): PlanTicket[] {
  const random = generator(seed);
  const perStep = 25;
  const count = 1000;
  const pick = (from: number, to: number) => from + Math.floor(random() * (to - from));
  const deps: Set<number>[] = Array.from({ length: count }, () => new Set());
  const later = Array.from({ length: count - perStep }, (_, i) => i + perStep);
  for (const index of later) {
    const step = Math.floor(index / perStep);
    deps[index]?.add(pick((step - 1) * perStep, step * perStep));
  }
  let added = later.length;
  while (added < 3000) {
    const index = later[pick(0, later.length)] as number;
    const step = Math.floor(index / perStep);
    const set = deps[index] as Set<number>;
    const dep = pick(0, step * perStep);
    if (set.has(dep)) continue;
    set.add(dep);
    added++;
  }
  return deps.map((set, index) =>
    planTicket(index + 1, {
      title: `Generated ticket ${index + 1}`,
      assignee: GENERATED_ASSIGNEES[pick(0, GENERATED_ASSIGNEES.length)] ?? null,
      category: CATEGORIES[pick(0, CATEGORIES.length)] ?? "unstarted",
      dependsOn: [...set].map((dep) => dep + 1).sort((a, b) => a - b),
    }),
  );
}
