import { describe, expect, test } from "bun:test";
import type { PageRecord } from "../../../src/core/page.ts";
import { brokenLinks } from "../../../src/tui/state/page-links.ts";

function page(name: string, body: string | null): PageRecord {
  return { id: 0, name, folder: null, body, created: "", updated: "", etag: "" };
}

describe("brokenLinks", () => {
  test("counts the links to the old name in every body, its own page's included, and no other", () => {
    const pages = [
      page("New", "Me: [[old]]. Another: [[Other]]."),
      page("A", "[[Old]] and [[OLD|text]], in a list:\n\n- [ ] [[Old]]"),
      page("B", "Code is no link: `[[Old]]`\n\n```\n[[Old]]\n```"),
      page("C", null),
      page("Other", "[[#12]] [[Older]]"),
    ];
    expect(brokenLinks(pages, "Old")).toBe(4);
  });

  test("links side by side count one each", () => {
    expect(brokenLinks([page("New", "[[Old]][[Old]]")], "Old")).toBe(2);
  });

  test("a rename that only changes case, or to a name another page takes back, breaks nothing", () => {
    expect(brokenLinks([page("OLD", "[[Old]]")], "Old")).toBe(0);
    expect(brokenLinks([page("Old", "[[Old]]"), page("New", "")], "old")).toBe(0);
  });
});
