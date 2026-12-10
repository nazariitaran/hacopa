import { describe, expect, test } from "bun:test";
import {
  checkFilterReferences,
  type FilterTicket,
  filterMatcher,
  filterPosition,
  filterReferences,
  filterTargets,
  filterWithout,
  missingReferences,
  parseFilter,
  quoteFilterText,
  renamedInFilter,
  storedFilter,
} from "../../../src/core/plan/filter.ts";
import { catchHacopaError, expectHacopaError } from "../../hacopa-error.ts";

function ticket(id: number, fields: Partial<FilterTicket> = {}): FilterTicket {
  return { id, title: `Ticket ${id}`, milestone: null, assignee: null, tags: [], ...fields };
}

const TICKETS: readonly FilterTicket[] = [
  ticket(1, { milestone: "Beta", tags: ["ui"], assignee: "dana" }),
  ticket(2, { milestone: "Beta", tags: ["api", "UI"] }),
  ticket(3, { milestone: "Launch", tags: ["api"], assignee: "Lee" }),
  ticket(4, { title: "Write the docs" }),
  ticket(5, { milestone: "Ünïcode", tags: ["docs"], assignee: "dana" }),
];

/** The ids of the tickets the filter holds. */
function held(source: string): number[] {
  const holds = filterMatcher(parseFilter(source));
  return TICKETS.filter(holds).map((each) => each.id);
}

function refusal(source: string) {
  return catchHacopaError(() => parseFilter(source));
}

describe("a filter", () => {
  test("blank holds every ticket", () => {
    for (const blank of ["", "  ", "\n\t "]) {
      expect(parseFilter(blank)).toBeNull();
      expect(held(blank)).toEqual([1, 2, 3, 4, 5]);
    }
    expect(storedFilter("  \n")).toBeNull();
    expect(storedFilter(undefined)).toBeNull();
    expect(storedFilter(' tag = "a" ')).toBe(' tag = "a" ');
  });

  test("compares each field with = and !=, ignoring case", () => {
    expect(held('milestone = "beta"')).toEqual([1, 2]);
    expect(held('milestone != "Beta"')).toEqual([3, 4, 5]);
    expect(held('title = "write THE docs"')).toEqual([4]);
    expect(held("id = 3")).toEqual([3]);
    expect(held("id != 3")).toEqual([1, 2, 4, 5]);
    expect(held('assignee = "DANA"')).toEqual([1, 5]);
    expect(held('milestone = "ÜNÏCODE"')).toEqual([5]);
  });

  test("takes a tag as a set: = has it, != lacks it, in has any, not in has none", () => {
    expect(held('tag = "ui"')).toEqual([1, 2]);
    expect(held('tag != "ui"')).toEqual([3, 4, 5]);
    expect(held('tag in ("ui", "docs")')).toEqual([1, 2, 5]);
    expect(held('tag not in ("ui", "docs")')).toEqual([3, 4]);
  });

  test("reads none as the null of milestone, assignee and tag", () => {
    expect(held("milestone = none")).toEqual([4]);
    expect(held("milestone != none")).toEqual([1, 2, 3, 5]);
    expect(held('milestone in ("Launch", none)')).toEqual([3, 4]);
    expect(held("assignee = none")).toEqual([2, 4]);
    expect(held("tag = none")).toEqual([4]);
    expect(held("tag != none")).toEqual([1, 2, 3, 5]);
    expect(held('tag not in ("ui", none)')).toEqual([3, 5]);
  });

  test("binds and tighter than or, and groups with parentheses", () => {
    expect(held('milestone = "Launch" or tag = "ui" and assignee = "dana"')).toEqual([1, 3]);
    expect(held('(milestone = "Launch" or tag = "ui") and assignee = "dana"')).toEqual([1]);
    expect(held('tag = "api" and id != 3 or milestone = none')).toEqual([2, 4]);
    expect(held("((id = 1))")).toEqual([1]);
  });

  test("ignores case in keywords and fields, and spans lines", () => {
    expect(held('MILESTONE In ("Beta")\n  AND Tag NOT IN ("api")\nOr id = 4')).toEqual([1, 4]);
    expect(held("milestone = NONE")).toEqual([4]);
  });

  test("reads escaped quotes and backslashes", () => {
    const holds = filterMatcher(parseFilter('milestone = "say \\"hi\\" \\\\ now"'));
    expect(holds(ticket(9, { milestone: 'say "hi" \\ now' }))).toBe(true);
    expect(quoteFilterText('say "hi" \\ now')).toBe('"say \\"hi\\" \\\\ now"');
  });
});

describe("a filter that does not parse", () => {
  test("says where, from 1, the column in characters", () => {
    expect(filterPosition("ab\ncdé f", 8)).toEqual({ line: 2, column: 6 });
    expect(filterPosition("", 0)).toEqual({ line: 1, column: 1 });
  });

  const cases: readonly [string, number, number][] = [
    ['milestone = "Beta" or', 1, 22],
    ['milestone == "Beta"', 1, 12],
    ['status = "Done"', 1, 1],
    ['milestone = "Beta"\n  and (tag = "ui"', 2, 18],
    ["id = abc", 1, 6],
    ['id = "12"', 1, 6],
    ["id = 0", 1, 6],
    ["id = 12x", 1, 6],
    ["id = none", 1, 6],
    ["title = none", 1, 9],
    ["milestone = Beta", 1, 13],
    ["milestone = 2026", 1, 13],
    ['milestone = ""', 1, 13],
    ['milestone = "Beta', 1, 13],
    ['milestone = "a\\b"', 1, 15],
    ["tag in ()", 1, 9],
    ['tag in ("a" "b")', 1, 13],
    ['tag not ("a")', 1, 9],
    ['tag in "a"', 1, 8],
    ['tag = "a" tag = "b"', 1, 11],
    ['tag = "a" & id = 2', 1, 11],
    ["id = 1)", 1, 7],
    ["and", 1, 1],
  ];
  for (const [source, line, column] of cases) {
    test(JSON.stringify(source), async () => {
      const error = await refusal(source);
      expect(error.code).toBe("validation");
      expect(error.details).toEqual({ rule: "plan-filter", line, column });
      expect(error.message.startsWith(`plan filter, line ${line}, column ${column}: `)).toBe(true);
    });
  }

  test("says to compare with one = after ==", async () => {
    expect((await refusal('milestone == "Beta"')).message).toBe(
      "plan filter, line 1, column 12: compare with one =, as in id = 12",
    );
  });

  test("does not repeat a word it does not know", async () => {
    const error = await refusal('secretword = "x"');
    expect(error.message).not.toContain("secretword");
  });
});

describe("a filter's references", () => {
  const targets = filterTargets(TICKETS, [{ name: "Beta" }, { name: "Launch" }]);

  test("are the ids, titles and milestones it names, each once, in order", () => {
    const node = parseFilter(
      'id in (3, 9, 3) or title = "Write the docs" or milestone in ("beta", "Gone", "BETA") or tag = "x" or assignee = "y" or milestone = none',
    );
    expect(filterReferences(node)).toEqual([
      { field: "id", value: 3 },
      { field: "id", value: 9 },
      { field: "title", value: "Write the docs" },
      { field: "milestone", value: "beta" },
      { field: "milestone", value: "Gone" },
    ]);
    expect(missingReferences(node, targets)).toEqual([
      { field: "id", value: 9 },
      { field: "milestone", value: "Gone" },
    ]);
  });

  test("must exist on save, but tags and assignees need not", () => {
    const source = 'milestone = "Beta" and tag = "new" or assignee = "nobody"';
    expect(() => checkFilterReferences(source, parseFilter(source), targets, null)).not.toThrow();
    const check = (text: string) => () =>
      checkFilterReferences(text, parseFilter(text), targets, null);
    expectHacopaError(check("id in (1, 99)"), {
      code: "validation",
      details: { rule: "plan-filter", line: 1, column: 11, field: "id", value: 99 },
    });
    expectHacopaError(check('tag = "a" or\nmilestone = "Bta"'), {
      details: { rule: "plan-filter", line: 2, column: 13, field: "milestone", value: "Bta" },
    });
    const title = catchHacopaError(check('title = "Secret plans"'));
    expect(title.details).toEqual({ rule: "plan-filter", line: 1, column: 9, field: "title" });
    expect(title.message).not.toContain("Secret");
  });

  test("the filter replaced already named may stay missing", () => {
    const previous = parseFilter('milestone = "gone" or id = 99');
    const source = 'milestone = "Gone" or id = 99 or id = 1';
    expect(() =>
      checkFilterReferences(source, parseFilter(source), targets, previous),
    ).not.toThrow();
    const added = 'milestone = "Gone" or id = 98';
    expectHacopaError(() => checkFilterReferences(added, parseFilter(added), targets, previous), {
      details: { rule: "plan-filter", line: 1, column: 28, field: "id", value: 98 },
    });
  });
});

describe("a rename in a filter", () => {
  test("rewrites the field's values that name it and keeps the rest as written", () => {
    const source = 'milestone in ("beta",  "Launch")\n  or tag = "beta" or milestone != "BETA"';
    expect(renamedInFilter(source, "milestone", "Beta", 'Beta "2"')).toBe(
      'milestone in ("Beta \\"2\\"",  "Launch")\n  or tag = "beta" or milestone != "Beta \\"2\\""',
    );
    expect(renamedInFilter(source, "tag", "beta", "gamma")).toBe(
      'milestone in ("beta",  "Launch")\n  or tag = "gamma" or milestone != "BETA"',
    );
    expect(renamedInFilter(source, "tag", "other", "x")).toBe(source);
  });

  test("leaves text that does not parse as it is", () => {
    expect(renamedInFilter('milestone = "Beta" or', "milestone", "Beta", "B")).toBe(
      'milestone = "Beta" or',
    );
  });
});

describe("a filter without a ticket", () => {
  test("is id != when there was no filter", () => {
    expect(filterWithout(null, 4)).toBe("id != 4");
    expect(filterWithout("  ", 4)).toBe("id != 4");
  });

  test("adds the id to a last id exclusion of the top and", () => {
    expect(filterWithout('tag = "ui" and id != 2', 4)).toBe('tag = "ui" and id not in (2, 4)');
    expect(filterWithout('tag = "ui" and id not in (2, 3)', 4)).toBe(
      'tag = "ui" and id not in (2, 3, 4)',
    );
    expect(filterWithout("id != 4", 4)).toBe("id != 4");
  });

  test("adds and id != otherwise, in parentheses after an or", () => {
    expect(filterWithout('tag = "ui"\n', 4)).toBe('tag = "ui" and id != 4');
    expect(filterWithout('tag = "ui" or id = 4', 4)).toBe('(tag = "ui" or id = 4) and id != 4');
    expect(filterWithout('id != 2 and tag = "ui"', 4)).toBe('id != 2 and tag = "ui" and id != 4');
  });

  test("holds what the filter held but the ticket", () => {
    for (const source of ['tag = "ui" or id = 3', "milestone != none and id != 1", ""]) {
      const before = held(source);
      for (const id of before) {
        expect(held(filterWithout(storedFilter(source), id))).toEqual(
          before.filter((each) => each !== id),
        );
      }
    }
  });
});
