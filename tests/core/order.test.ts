import { describe, expect, test } from "bun:test";
import { reorderedIds } from "../../src/core/order.ts";
import { expectHacopaError } from "../hacopa-error.ts";

describe("the order after a move", () => {
  const items = [1, 2, 3, 4].map((id) => ({ id }));

  test("places the item before or after the anchor", () => {
    expect(reorderedIds(items, 4, "before", 2)).toEqual([1, 4, 2, 3]);
    expect(reorderedIds(items, 1, "after", 3)).toEqual([2, 3, 1, 4]);
    expect(reorderedIds(items, 1, "after", 4)).toEqual([2, 3, 4, 1]);
    expect(reorderedIds(items, 4, "before", 1)).toEqual([4, 1, 2, 3]);
  });

  test("follows the list's order, not the ids'", () => {
    const unsorted = [{ id: 1 }, { id: 4 }, { id: 2 }];
    expect(reorderedIds(unsorted, 2, "before", 1)).toEqual([2, 1, 4]);
    expect(reorderedIds(unsorted, 1, "after", 2)).toEqual([4, 2, 1]);
    expect(reorderedIds(unsorted, 1, "before", 4)).toEqual([1, 4, 2]);
  });

  test("a move to where the item already is keeps the order", () => {
    expect(reorderedIds(items, 2, "after", 1)).toEqual([1, 2, 3, 4]);
    expect(reorderedIds(items, 2, "before", 3)).toEqual([1, 2, 3, 4]);
  });

  test("an item or an anchor that is not in the list is refused", () => {
    expectHacopaError(() => reorderedIds(items, 9, "before", 1), { code: "unexpected" });
    expectHacopaError(() => reorderedIds(items, 1, "after", 9), { code: "unexpected" });
  });

  test("the refusal names the missing id, the moving one first", () => {
    for (const [moving, anchor, id] of [
      [9, 1, 9],
      [1, 8, 8],
      [9, 8, 9],
    ] as const) {
      expectHacopaError(() => reorderedIds(items, moving, "before", anchor), {
        code: "unexpected",
        details: { id },
      });
    }
  });
});
