import { describe, expect, test } from "bun:test";
import {
  addressedPlan,
  checkPlanName,
  checkPlanNameFree,
} from "../../../src/core/entities/plan.ts";
import { isLaneChoice, LANE_CHOICES } from "../../../src/core/plan/lanes.ts";
import { expectHacopaError } from "../../hacopa-error.ts";

const PLANS = [
  { id: 1, name: "Launch" },
  { id: 3, name: "Über plan" },
];

describe("a plan name", () => {
  test("follows the name rules, with the rule plan-name", () => {
    expect(() => checkPlanName("Milestone 7: plans")).not.toThrow();
    for (const bad of ["", "  ", "Two\nlines", "Tab\there", "Esc\u001b[31m"]) {
      expectHacopaError(() => checkPlanName(bad), {
        code: "validation",
        details: { rule: "plan-name" },
      });
    }
  });

  test("is free unless another plan has it ignoring case", () => {
    expect(() => checkPlanNameFree("Beta", PLANS)).not.toThrow();
    expect(() => checkPlanNameFree("über PLAN", PLANS, 3)).not.toThrow();
    expectHacopaError(() => checkPlanNameFree("ÜBER plan", PLANS, 1), {
      code: "name-taken",
      details: { name: "Über plan" },
    });
  });

  test("addresses a plan by id, and a missing id is not-found", () => {
    expect(addressedPlan(PLANS, 3).name).toBe("Über plan");
    const error = expectHacopaError(() => addressedPlan(PLANS, 9), {
      code: "not-found",
      details: { id: 9 },
    });
    expect(error.message).toBe("plan 9 does not exist");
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
