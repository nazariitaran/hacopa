import { describe, expect, test } from "bun:test";
import {
  addressedMilestone,
  checkMilestoneName,
  checkMilestoneNameFree,
  checkOtherMilestone,
  isMilestoneDate,
  namedMilestone,
  progressOf,
  reorderedMilestoneIds,
  storedMilestoneDate,
} from "../../src/core/milestone.ts";
import type { StatusCategory } from "../../src/core/status.ts";
import { matchingTickets, type TicketRecord } from "../../src/core/ticket.ts";
import { expectHacopaError } from "../hacopa-error.ts";

const MILESTONES = [
  { id: 1, name: "Alpha" },
  { id: 4, name: "Über" },
  { id: 2, name: "Beta" },
];

describe("a milestone name", () => {
  test("follows the name rules, with the rule milestone-name", () => {
    expect(() => checkMilestoneName("Milestone 6: milestones")).not.toThrow();
    for (const bad of ["", "  ", "Two\nlines", "Tab\there", "Esc\u001b[31m"]) {
      expectHacopaError(() => checkMilestoneName(bad), {
        code: "validation",
        details: { rule: "milestone-name" },
      });
    }
  });

  test("is free unless another milestone has it ignoring case, letters outside ASCII included", () => {
    expect(() => checkMilestoneNameFree("Gamma", MILESTONES)).not.toThrow();
    expect(() => checkMilestoneNameFree("über", MILESTONES, 4)).not.toThrow();
    expectHacopaError(() => checkMilestoneNameFree("ÜBER", MILESTONES, 1), {
      code: "name-taken",
      details: { name: "Über" },
    });
  });
});

describe("a milestone date", () => {
  test("is a real day written as YYYY-MM-DD", () => {
    for (const good of ["2026-02-28", "2024-02-29", "2000-02-29", "2026-12-31", "2026-04-30"]) {
      expect({ good, ok: isMilestoneDate(good) }).toEqual({ good, ok: true });
    }
    for (const bad of [
      "2026-02-30",
      "2026-02-29",
      "1900-02-29",
      "2026-04-31",
      "2026-13-01",
      "2026-00-10",
      "2026-01-00",
      "2026-1-05",
      "26-01-05",
      "2026-01-05T00:00",
      " 2026-01-05",
      "2026/01/05",
      "２０２６-01-05",
    ]) {
      expect({ bad, ok: isMilestoneDate(bad) }).toEqual({ bad, ok: false });
    }
  });

  test("is stored as written, empty or null is none, and a bad one is refused with milestone-date", () => {
    expect(storedMilestoneDate("2026-03-01")).toBe("2026-03-01");
    for (const none of ["", null, undefined]) expect(storedMilestoneDate(none)).toBeNull();
    expectHacopaError(() => storedMilestoneDate("2026-02-30"), {
      code: "validation",
      details: { rule: "milestone-date" },
    });
  });
});

describe("a milestone's progress", () => {
  const of = (...categories: StatusCategory[]) =>
    progressOf(categories.map((category) => ({ category })));

  test("a milestone with no tickets is 0 of 0", () => {
    expect(of()).toEqual({ tickets: 0, complete: 0 });
  });

  test("every ticket counts, Backlog ones included, and every complete status completes", () => {
    // Done and a user-added Won't do are both in the complete category.
    expect(of("backlog", "unstarted", "started", "complete", "complete")).toEqual({
      tickets: 5,
      complete: 2,
    });
    expect(of("backlog", "backlog")).toEqual({ tickets: 2, complete: 0 });
  });
});

describe("finding a milestone", () => {
  test("an addressed one is found by id, and a missing id is not-found", () => {
    expect(addressedMilestone(MILESTONES, 4).name).toBe("Über");
    const error = expectHacopaError(() => addressedMilestone(MILESTONES, 9), {
      code: "not-found",
      details: { id: 9 },
    });
    expect(error.message).toBe("milestone 9 does not exist");
  });

  test("one named as a value matches the name ignoring case, or the id", () => {
    expect(namedMilestone(MILESTONES, "BETA").id).toBe(2);
    expect(namedMilestone(MILESTONES, 4).name).toBe("Über");
  });

  test("one named as a value that does not exist is unknown-milestone, with the milestones", () => {
    expectHacopaError(() => namedMilestone([], "Gamma"), {
      code: "validation",
      details: { rule: "unknown-milestone", name: "Gamma", milestones: [] },
    });
    expectHacopaError(() => namedMilestone(MILESTONES, 9), {
      code: "validation",
      details: { rule: "unknown-milestone", id: 9, milestones: ["Alpha", "Über", "Beta"] },
    });
  });
});

describe("moving a milestone", () => {
  test("places it before or after the anchor", () => {
    expect(reorderedMilestoneIds(MILESTONES, 2, "before", 1)).toEqual([2, 1, 4]);
    expect(reorderedMilestoneIds(MILESTONES, 1, "after", 2)).toEqual([4, 2, 1]);
    expect(reorderedMilestoneIds(MILESTONES, 1, "before", 4)).toEqual([1, 4, 2]);
  });

  test("relative to itself is refused", () => {
    const alpha = { id: 1, name: "Alpha" };
    expect(() => checkOtherMilestone(alpha, { id: 2 })).not.toThrow();
    expectHacopaError(() => checkOtherMilestone(alpha, alpha), {
      code: "validation",
      details: { rule: "same-milestone" },
    });
  });
});

describe("the ticket filter by milestone", () => {
  const ticket = (id: number, milestone: string | null): TicketRecord => ({
    id,
    title: `T${id}`,
    description: null,
    status: "To do",
    category: "unstarted",
    tags: [],
    assignee: null,
    milestone,
    dependsOn: [],
    created: "2026-11-25T00:00:00.000Z",
    updated: "2026-11-25T00:00:00.000Z",
    etag: "aB3dE9",
  });
  const tickets = [ticket(3, "Über"), ticket(1, null), ticket(2, "Alpha"), ticket(4, "über")];

  test("matches the milestone's name ignoring case, keeps the order, and never a ticket in none", () => {
    expect(matchingTickets(tickets, { milestone: "ÜBER" }).map((t) => t.id)).toEqual([3, 4]);
    expect(matchingTickets(tickets, { milestone: "alpha" }).map((t) => t.id)).toEqual([2]);
    expect(matchingTickets(tickets, { milestone: "Gamma" })).toEqual([]);
    expect(matchingTickets(tickets, { milestone: "über", status: "to do" })).toHaveLength(2);
    expect(matchingTickets(tickets, {}).map((t) => t.id)).toEqual([3, 1, 2, 4]);
  });
});
