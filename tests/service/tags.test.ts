import { describe, expect, test } from "bun:test";
import { deleteTag, listTags, renameTag } from "../../src/service/tags.ts";
import { createTicket, getTicket, updateTicket } from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

describe("the tag service", () => {
  test("lists, renames and deletes by name ignoring case, editing the tickets now", async () => {
    await withProject(async (project) => {
      const loaded = await createTicket(project, { title: "First", tags: ["cli", "docs"] });
      await createTicket(project, { title: "Second", tags: ["CLI"] });
      expect(await listTags(project)).toEqual([
        { name: "cli", tickets: 2 },
        { name: "docs", tickets: 1 },
      ]);
      const before = Date.now();
      const rename = await renameTag(project, "CLI", "tools");
      expect(rename).toEqual({
        tag: { name: "tools", tickets: 2 },
        previousName: "cli",
        changedTicketIds: [1, 2],
      });
      const renamed = await getTicket(project, 1);
      expect(renamed.tags).toEqual(["docs", "tools"]);
      expect(Date.parse(renamed.updated)).toBeGreaterThanOrEqual(before);
      const stale = await rejectionOf(updateTicket(project, 1, { tags: ["cli"] }, loaded.etag));
      expect(stale.code).toBe("conflict");
      expect(await deleteTag(project, "TOOLS")).toEqual({
        deleted: { name: "tools", tickets: 2 },
        changedTicketIds: [1, 2],
      });
      expect(await listTags(project)).toEqual([{ name: "docs", tickets: 1 }]);
    });
  });

  test("passes the store's errors on", async () => {
    await withProject(async (project) => {
      await createTicket(project, { title: "T", tags: ["cli", "tui"] });
      expect((await rejectionOf(renameTag(project, "cli", "TUI"))).code).toBe("name-taken");
      expect((await rejectionOf(renameTag(project, "nope", "x"))).code).toBe("not-found");
      expect((await rejectionOf(renameTag(project, "cli", " "))).details).toEqual({
        rule: "tag-name",
      });
      expect((await rejectionOf(deleteTag(project, "nope"))).code).toBe("not-found");
    });
  });

  test("the results are plain JSON with camelCase fields", async () => {
    await withProject(async (project) => {
      await createTicket(project, { title: "T", tags: ["cli", "tui"] });
      const tags = await listTags(project);
      expect(JSON.parse(JSON.stringify(tags))).toEqual(tags);
      expect(Object.keys(tags[0] ?? {})).toEqual(["name", "tickets"]);
      expect(Object.keys(await renameTag(project, "cli", "tools"))).toEqual([
        "tag",
        "previousName",
        "changedTicketIds",
      ]);
      expect(Object.keys(await deleteTag(project, "tui"))).toEqual(["deleted", "changedTicketIds"]);
    });
  });
});
