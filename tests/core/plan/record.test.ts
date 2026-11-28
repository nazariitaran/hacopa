import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../../src/core/errors.ts";
import { progressOf } from "../../../src/core/milestone.ts";
import { isLaneChoice, LANE_CHOICES } from "../../../src/core/plan/lanes.ts";
import {
  addressedPlan,
  checkPlanName,
  checkPlanNameFree,
  checkPlanOverlap,
  type PlanFilters,
  planMembership,
  planProgress,
  type TicketCount,
} from "../../../src/core/plan/record.ts";
import { generator } from "../../fixtures/tickets.ts";

function errorOf(run: () => unknown): HacopaError {
  try {
    run();
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

function filters(
  include: Partial<PlanFilters["include"]> = {},
  exclude: Partial<PlanFilters["exclude"]> = {},
): PlanFilters {
  return {
    include: { tickets: [], milestones: [], ...include },
    exclude: { tickets: [], milestones: [], ...exclude },
  };
}

const PLANS = [
  { id: 1, name: "Launch" },
  { id: 3, name: "Über plan" },
];

describe("a plan name", () => {
  test("follows the name rules, with the rule plan-name", () => {
    expect(() => checkPlanName("Milestone 7: plans")).not.toThrow();
    for (const bad of ["", "  ", "Two\nlines", "Tab\there", "Esc\u001b[31m"]) {
      const error = errorOf(() => checkPlanName(bad));
      expect([error.code, error.details]).toEqual(["validation", { rule: "plan-name" }]);
    }
  });

  test("is free unless another plan has it ignoring case", () => {
    expect(() => checkPlanNameFree("Beta", PLANS)).not.toThrow();
    expect(() => checkPlanNameFree("über PLAN", PLANS, 3)).not.toThrow();
    const error = errorOf(() => checkPlanNameFree("ÜBER plan", PLANS, 1));
    expect([error.code, error.details]).toEqual(["name-taken", { name: "Über plan" }]);
  });

  test("addresses a plan ignoring case, and a missing one is not-found with the names", () => {
    expect(addressedPlan(PLANS, "launch").id).toBe(1);
    const error = errorOf(() => addressedPlan(PLANS, "Gone"));
    expect([error.code, error.details]).toEqual([
      "not-found",
      { name: "Gone", plans: ["Launch", "Über plan"] },
    ]);
    expect(errorOf(() => addressedPlan([], "Gone")).message).toContain("there are no plans");
  });
});

describe("the lane choices", () => {
  test("are none and assignee", () => {
    expect(LANE_CHOICES).toEqual(["none", "assignee"]);
    expect(isLaneChoice("assignee")).toBe(true);
    expect(isLaneChoice("tag")).toBe(false);
    expect(isLaneChoice("toString")).toBe(false);
  });
});

describe("the overlap rule", () => {
  test("lets a plan include and exclude different things", () => {
    expect(() =>
      checkPlanOverlap(filters({ tickets: [1, 2], milestones: ["A"] }, { tickets: [3] })),
    ).not.toThrow();
  });

  test("refuses a ticket or a milestone both included and excluded, naming each once", () => {
    const error = errorOf(() =>
      checkPlanOverlap(
        filters(
          { tickets: [5, 2, 2, 9], milestones: ["Alpha", "Beta", "alpha"] },
          { tickets: [2, 5], milestones: ["ALPHA"] },
        ),
      ),
    );
    expect([error.code, error.details]).toEqual([
      "validation",
      { rule: "plan-overlap", tickets: [2, 5], milestones: ["Alpha"] },
    ]);
  });

  test("names empty lists when only one kind overlaps", () => {
    const error = errorOf(() =>
      checkPlanOverlap(filters({ milestones: ["M"] }, { milestones: ["m"] })),
    );
    expect(error.details).toEqual({ rule: "plan-overlap", tickets: [], milestones: ["M"] });
  });
});

describe("membership", () => {
  const tickets = [
    { id: 1, milestone: "Alpha" },
    { id: 2, milestone: "Alpha" },
    { id: 3, milestone: "Beta" },
    { id: 4, milestone: null },
  ];
  const held = (plan: PlanFilters) => tickets.filter(planMembership(plan)).map((t) => t.id);

  test("a plan with no filters holds every ticket", () => {
    expect(held(filters())).toEqual([1, 2, 3, 4]);
  });

  test("a plan that only excludes holds every other ticket", () => {
    expect(held(filters({}, { tickets: [4], milestones: ["beta"] }))).toEqual([1, 2]);
  });

  test("an excluded id is out, even when the id or its milestone is included", () => {
    expect(held(filters({ tickets: [1, 3], milestones: ["Alpha"] }, { tickets: [1] }))).toEqual([
      2, 3,
    ]);
  });

  test("an included id is in, which picks a ticket out of an excluded milestone", () => {
    expect(held(filters({ tickets: [2] }, { milestones: ["alpha"] }))).toEqual([2]);
    expect(held(filters({ tickets: [2, 4] }, { milestones: ["Alpha"] }))).toEqual([2, 4]);
  });

  test("an excluded milestone is out, ahead of an included one", () => {
    expect(held(filters({ milestones: ["Alpha", "Beta"] }, { milestones: ["BETA"] }))).toEqual([
      1, 2,
    ]);
  });

  test("an included milestone is in, ignoring case", () => {
    expect(held(filters({ milestones: ["beta"] }))).toEqual([3]);
  });

  test("anything else is out once the plan includes a ticket or a milestone", () => {
    expect(held(filters({ tickets: [4] }))).toEqual([4]);
    expect(held(filters({ milestones: ["Gamma"] }))).toEqual([]);
  });

  test("an empty project gives an empty plan", () => {
    expect([].filter(planMembership(filters()))).toEqual([]);
  });
});

describe("progress", () => {
  test("counted by milestone and category matches counting the members, on random plans", () => {
    const random = generator(5);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const milestones = [null, "Alpha", "Beta", "Über"];
    const spellings = ["alpha", "ALPHA", "Beta", "ÜBER", "über", "Gamma"];
    const categories = ["backlog", "unstarted", "started", "complete"] as const;
    const some = <T>(item: () => T): T[] => Array.from({ length: Math.floor(random() * 4) }, item);
    for (let round = 0; round < 2000; round++) {
      const tickets = Array.from({ length: Math.floor(random() * 12) }, (_, n) => ({
        id: n + 1,
        milestone: pick(milestones),
        category: pick(categories),
      }));
      const id = () => 1 + Math.floor(random() * 14);
      const plan = filters(
        { tickets: some(id), milestones: some(() => pick(spellings)) },
        { tickets: some(id), milestones: some(() => pick(spellings)) },
      );
      const counts = new Map<string, TicketCount>();
      for (const { milestone, category } of tickets) {
        const key = `${milestone}/${category}`;
        const count = (counts.get(key)?.tickets ?? 0) + 1;
        counts.set(key, { milestone, category, tickets: count });
      }
      const listed = new Map(tickets.map((ticket) => [ticket.id, ticket]));
      expect(planProgress(plan, [...counts.values()], listed)).toEqual(
        progressOf(tickets.filter(planMembership(plan))),
      );
    }
  });
});
