import { describe, expect, test } from "bun:test";
import {
  changedTags,
  checkCategoryFilter,
  checkNewTicket,
  checkTicketChange,
  isTicketId,
  placeAnchor,
  storedAssignee,
  storedDescription,
  tagSet,
} from "../../../src/core/entities/ticket.ts";
import { HacopaError } from "../../../src/core/errors.ts";
import { expectHacopaError } from "../../hacopa-error.ts";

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

describe("a ticket's place", () => {
  test("names the anchor", () => {
    expect(placeAnchor(1, { before: 2 })).toBe(2);
    expect(placeAnchor(1, { after: 3 })).toBe(3);
  });

  test("next to the ticket itself is refused", () => {
    for (const place of [{ before: 4 }, { after: 4 }]) {
      const error = (() => {
        try {
          placeAnchor(4, place);
        } catch (thrown) {
          return thrown;
        }
      })();
      expect(error).toBeInstanceOf(HacopaError);
      expect((error as HacopaError).details).toEqual({ rule: "same-ticket", id: 4 });
    }
  });
});
