import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import {
  changedTags,
  checkCategoryFilter,
  checkNewTicket,
  checkTicketChange,
  isEtag,
  isoTime,
  isTicketId,
  newEtag,
  type RandomBytes,
  storedAssignee,
  storedDescription,
  tagSet,
} from "../../src/core/ticket.ts";

test("an etag is 6 letters or digits", () => {
  for (const etag of ["aB3dE9", "000000", "ZZZZZZ"]) expect(isEtag(etag)).toBe(true);
  for (const bad of ["abc", "abcdefg", "ab-cd!", "abcdé1", "", "abcde\n"]) {
    expect(isEtag(bad)).toBe(false);
  }
});

/** Hands out the given byte batches in turn. */
function bytesFrom(...batches: number[][]): RandomBytes {
  let next = 0;
  return (length) => {
    const batch = batches[next++];
    if (batch === undefined || batch.length !== length) throw new Error("ran out of test bytes");
    return Uint8Array.from(batch);
  };
}

describe("a new etag", () => {
  test("is 6 letters or digits", () => {
    for (let n = 0; n < 1000; n++) expect(isEtag(newEtag())).toBe(true);
  });

  test("maps each byte to one character of the alphabet", () => {
    expect(newEtag(undefined, bytesFrom([0, 25, 26, 51, 52, 61]))).toBe("AZaz09");
    expect(newEtag(undefined, bytesFrom([62, 123, 185, 186, 247, 0]))).toBe("A99A9A");
  });

  test("skips the bytes that would favour some characters", () => {
    const random = bytesFrom([248, 255, 0, 1, 2, 3], [4, 5, 250, 251, 252, 253]);
    expect(newEtag(undefined, random)).toBe("ABCDEF");
  });

  test("is never the previous etag", () => {
    const random = bytesFrom([0, 1, 2, 3, 4, 5], [5, 4, 3, 2, 1, 0]);
    expect(newEtag("ABCDEF", random)).toBe("FEDCBA");
  });
});

function refusal(check: () => unknown): [string, unknown] | undefined {
  try {
    check();
  } catch (error) {
    if (error instanceof HacopaError) return [error.code, error.details];
    throw error;
  }
  return undefined;
}

const BAD_NAMES = ["", "  ", "Two\nlines", "Tab\there", "Esc\u001b[31m", "Del\u007f"];

describe("a new ticket", () => {
  test("needs a title that is not blank and holds no control character", () => {
    expect(refusal(() => checkNewTicket({ title: "Fix it" }))).toBeUndefined();
    for (const title of BAD_NAMES) {
      expect([title, refusal(() => checkNewTicket({ title }))]).toEqual([
        title,
        ["validation", { rule: "ticket-title" }],
      ]);
    }
  });

  test("refuses a bad tag or assignee, and takes an empty assignee as none", () => {
    for (const tag of BAD_NAMES) {
      expect(refusal(() => checkNewTicket({ title: "t", tags: ["ok", tag] }))).toEqual([
        "validation",
        { rule: "tag-name" },
      ]);
    }
    for (const assignee of BAD_NAMES.filter((name) => name !== "")) {
      expect(refusal(() => checkNewTicket({ title: "t", assignee }))).toEqual([
        "validation",
        { rule: "assignee" },
      ]);
    }
    expect(storedAssignee("")).toBeNull();
    expect(storedAssignee(null)).toBeNull();
    expect(storedAssignee("ada")).toBe("ada");
  });

  test("takes an empty description as none and keeps any other text as it is", () => {
    expect(storedDescription(undefined)).toBeNull();
    expect(storedDescription("")).toBeNull();
    expect(storedDescription(" Body\n\tline 2\n")).toBe(" Body\n\tline 2\n");
  });
});

describe("tags", () => {
  test("are a set compared ignoring case, keeping the first spelling", () => {
    expect(tagSet(["CLI", "tui", "cli", "Tui", "docs"])).toEqual(["CLI", "tui", "docs"]);
  });

  test("a change replaces the set, then adds and removes, ignoring case", () => {
    const current = ["cli", "tui"];
    expect(changedTags(current, { title: "t" })).toBeUndefined();
    expect(changedTags(current, { tags: [] })).toEqual([]);
    expect(changedTags(current, { addTags: ["CLI", "docs"] })).toEqual(["cli", "tui", "docs"]);
    expect(changedTags(current, { removeTags: ["TUI", "missing"] })).toEqual(["cli"]);
    expect(changedTags(current, { tags: ["a"], addTags: ["b"], removeTags: ["A"] })).toEqual(["b"]);
  });
});

describe("a change", () => {
  test("that names no field is refused", () => {
    expect(refusal(() => checkTicketChange({}))).toEqual(["validation", { rule: "empty-update" }]);
  });

  test("checks the title, the assignee and the tags it names", () => {
    expect(refusal(() => checkTicketChange({ assignee: "" }))).toBeUndefined();
    expect(refusal(() => checkTicketChange({ description: "" }))).toBeUndefined();
    expect(refusal(() => checkTicketChange({ title: " " }))?.[1]).toEqual({ rule: "ticket-title" });
    expect(refusal(() => checkTicketChange({ assignee: "a\nb" }))?.[1]).toEqual({
      rule: "assignee",
    });
    expect(refusal(() => checkTicketChange({ removeTags: [""] }))?.[1]).toEqual({
      rule: "tag-name",
    });
  });
});

test("a category filter is one of the four categories", () => {
  expect(checkCategoryFilter("backlog")).toBe("backlog");
  expect(refusal(() => checkCategoryFilter("Started"))).toEqual([
    "validation",
    {
      rule: "unknown-category",
      category: "Started",
      categories: ["backlog", "unstarted", "started", "complete"],
    },
  ]);
});

test("ticket ids are positive whole numbers", () => {
  for (const id of [1, 2, 800]) expect(isTicketId(id)).toBe(true);
  for (const id of [0, -1, 1.5, Number.NaN, 2 ** 53]) expect(isTicketId(id)).toBe(false);
});

test("times are ISO 8601 in UTC", () => {
  expect(isoTime(0)).toBe("1970-01-01T00:00:00.000Z");
});
