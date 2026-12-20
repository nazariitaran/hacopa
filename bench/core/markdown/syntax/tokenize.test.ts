import { test } from "bun:test";
import { CODE_FILETYPES } from "../../../../src/core/markdown/syntax/filetypes.ts";
import { tokenizeCode } from "../../../../src/core/markdown/syntax/tokenize.ts";
import { largeCode } from "../../../../tests/fixtures/code.ts";
import { expectWithinBudgets, timesOf } from "../../../budget.ts";

test("every tokenizer takes 50 KB of its language within budget", () => {
  expectWithinBudgets(
    CODE_FILETYPES.map((filetype) => {
      const code = largeCode(filetype, 50_000);
      return {
        what: `50 KB of ${filetype}`,
        times: timesOf(() => tokenizeCode(filetype, code), 5, 1),
        budgetMs: 200,
      };
    }),
  );
});
