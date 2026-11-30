import { test } from "bun:test";
import { sanitize } from "../../src/core/sanitize.ts";
import { expectWithinBudgets, timesOf } from "../budget.ts";

const ESC = "\x1b";
const HALF_MEGABYTE = 512 * 1024;

test("1 MB of each hostile escape pattern strips within budget", () => {
  const inputs: [string, string][] = [
    ["repeated CSI introducers", `${ESC}[`.repeat(HALF_MEGABYTE)],
    ["OSC introducers with no terminator", `${ESC}]`.repeat(HALF_MEGABYTE)],
    ["lone ESC before controls", `${ESC}\x01`.repeat(HALF_MEGABYTE)],
  ];
  expectWithinBudgets(
    inputs.map(([what, input]) => ({
      what: `1 MB of ${what}`,
      times: timesOf(() => sanitize(input), 5, 1),
      budgetMs: 1000,
    })),
  );
});
