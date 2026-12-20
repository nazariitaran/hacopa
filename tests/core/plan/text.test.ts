import { describe, expect, test } from "bun:test";
import { LANE_KINDS } from "../../../src/core/plan/lanes.ts";
import { layoutPlan } from "../../../src/core/plan/layout.ts";
import { planText } from "../../../src/core/plan/text.ts";
import { planTicket } from "../../fixtures/plans.ts";

describe("a title wider than its column", () => {
  const FLAG = "🇺🇦";
  const FAMILY = "👨‍👩‍👧‍👦";
  const CELL = 12;

  // "▷ #1 " takes 5 of the 12 cells and the cut's `…` one, so the title has 6.
  test.each([
    ["a flag that fits whole", `abcd${FLAG}tail`, `▷ #1 abcd${FLAG}…`],
    ["a flag over the cut", `abcde${FLAG}tail`, "▷ #1 abcde…"],
    ["a joined emoji that fits whole", `abcd${FAMILY}tail`, `▷ #1 abcd${FAMILY}…`],
    ["a joined emoji over the cut", `abcde${FAMILY}tail`, "▷ #1 abcde…"],
  ])("is cut between graphemes, and the next column stays in line: %s", (_, title, shown) => {
    const graph = layoutPlan({
      tickets: [planTicket(1, { title }), planTicket(2, { title: "Next", dependsOn: [1] })],
      outside: new Map(),
      lanes: LANE_KINDS.none,
    });
    const [header = "", , titles = ""] = planText(graph, null, CELL).split("\n");
    const next = titles.indexOf("⊘ #2");
    expect(titles.slice(0, next).trimEnd()).toBe(shown);
    expect(Bun.stringWidth(titles.slice(0, next))).toBe(header.indexOf("step 2"));
  });
});
