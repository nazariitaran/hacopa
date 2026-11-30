import { describe, expect, test } from "bun:test";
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
import { expectHacopaError } from "../hacopa-error.ts";

test("an etag is 6 letters or digits", () => {
  for (const etag of ["aB3dE9", "000000", "ZZZZZZ"]) expect(isEtag(etag)).toBe(true);
  for (const bad of ["abc", "abcdefg", "ab-cd!", "abcdé1", "", "abcde\n"]) {
    expect(isEtag(bad)).toBe(false);
  }
});

/** Hands out bytes from a deterministic byte stream regardless of chunk size requested. */
function byteStream(values: readonly number[]): RandomBytes {
  let cursor = 0;
  return (length) => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      const value = values[cursor++];
      if (value === undefined) throw new Error("ran out of test bytes");
      out[i] = value;
    }
    return out;
  };
}

describe("a new etag", () => {
  test("can be any letter or digit", () => {
    const random = byteStream(Array.from({ length: 66 }, (_, i) => i));
    const chars = new Set<string>();
    for (let n = 0; n < 11; n++) {
      const etag = newEtag(undefined, random);
      expect(isEtag(etag)).toBe(true);
      for (const char of etag) chars.add(char);
    }
    expect(chars.size).toBe(62);
  });

  test("skips a byte that would make some characters likelier than others", () => {
    const plain = newEtag(undefined, byteStream([0, 1, 2, 3, 4, 5]));
    const skipped = newEtag(undefined, byteStream([255, 0, 1, 2, 3, 4, 5, 0, 0, 0, 0, 0]));
    expect(skipped).toBe(plain);
  });

  test("is never the previous etag, even if the first draw collides", () => {
    const seed = Array.from({ length: 24 }, (_, i) => i);
    const first = newEtag(undefined, byteStream(seed));
    expect(isEtag(first)).toBe(true);
    // Repeat the same byte sequence so the first candidate matches `first`, then supply different bytes.
    const next = newEtag(
      first,
      byteStream([...seed.slice(0, 6), ...seed.map((b) => (b + 17) % 62)]),
    );
    expect(isEtag(next)).toBe(true);
    expect(next).not.toBe(first);
  });
});

const BAD_NAMES = ["", "  ", "Two\nlines", "Tab\there", "Esc\u001b[31m", "Del\u007f"];

describe("a new ticket", () => {
  test("needs a title that is not blank and holds no control character", () => {
    expect(() => checkNewTicket({ title: "Fix it" })).not.toThrow();
    for (const title of BAD_NAMES) {
      expectHacopaError(() => checkNewTicket({ title }), {
        code: "validation",
        details: { rule: "ticket-title" },
      });
    }
  });

  test("refuses a bad tag or assignee, and takes an empty assignee as none", () => {
    for (const tag of BAD_NAMES) {
      expectHacopaError(() => checkNewTicket({ title: "t", tags: ["ok", tag] }), {
        code: "validation",
        details: { rule: "tag-name" },
      });
    }
    for (const assignee of BAD_NAMES.filter((name) => name !== "")) {
      expectHacopaError(() => checkNewTicket({ title: "t", assignee }), {
        code: "validation",
        details: { rule: "assignee" },
      });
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
    expectHacopaError(() => checkTicketChange({}), {
      code: "validation",
      details: { rule: "empty-update" },
    });
  });

  test("checks the title, the assignee and the tags it names", () => {
    expect(() => checkTicketChange({ assignee: "" })).not.toThrow();
    expect(() => checkTicketChange({ description: "" })).not.toThrow();
    expectHacopaError(() => checkTicketChange({ title: " " }), {
      code: "validation",
      details: { rule: "ticket-title" },
    });
    expectHacopaError(() => checkTicketChange({ assignee: "a\nb" }), {
      code: "validation",
      details: { rule: "assignee" },
    });
    expectHacopaError(() => checkTicketChange({ removeTags: [""] }), {
      code: "validation",
      details: { rule: "tag-name" },
    });
  });
});

test("a category filter is one of the four categories", () => {
  expect(checkCategoryFilter("backlog")).toBe("backlog");
  expectHacopaError(() => checkCategoryFilter("Started"), {
    code: "validation",
    details: {
      rule: "unknown-category",
      category: "Started",
      categories: ["backlog", "unstarted", "started", "complete"],
    },
  });
});

test("ticket ids are positive whole numbers", () => {
  for (const id of [1, 2, 800]) expect(isTicketId(id)).toBe(true);
  for (const id of [0, -1, 1.5, Number.NaN, 2 ** 53]) expect(isTicketId(id)).toBe(false);
});

test("times are ISO 8601 in UTC", () => {
  expect(isoTime(0)).toBe("1970-01-01T00:00:00.000Z");
});
