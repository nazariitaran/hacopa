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
        changedPlanIds: [],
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
});
