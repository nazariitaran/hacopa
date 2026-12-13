import { describe, expect, test } from "bun:test";
import { markInboxItems } from "../../src/service/inbox.ts";
import {
  expectErrorRow,
  newProject,
  noProject,
  ok,
  type Place,
  run,
  stable,
  stableText,
  withHandle,
} from "./project-calls.ts";

async function flagged(): Promise<Place> {
  const place = await newProject();
  ok(await run(["ticket", "create", "--title", "Parse flags", "--json"], place));
  ok(
    await run(
      ["page", "create", "Guide", "--body", "-", "--json"],
      place,
      "# Guide\n\nCheck it.\n",
    ),
  );
  const created = ok(
    await run(
      [
        "page-comment",
        "create",
        "Guide",
        "--quote",
        "Check it.",
        "--body",
        "Which file?",
        "--author",
        "Claude",
        "--inbox",
        "--json",
      ],
      place,
    ),
  );
  expect(stable(created)).toMatchObject({ id: 1, comments: [{ id: 1, author: "Claude" }] });
  ok(await run(["page-comment", "reply", "1", "--body", "Plain reply", "--json"], place));
  ok(
    await run(
      ["page-comment", "reply", "1", "--body", "-", "--author", "Claude", "--inbox", "--json"],
      place,
      "Still waiting.\n\nSecond paragraph.\n",
    ),
  );
  const added = ok(
    await run(
      [
        "ticket",
        "comment",
        "add",
        "1",
        "--body",
        "Blocked on the parser",
        "--author",
        "Claude",
        "--inbox",
        "--json",
      ],
      place,
    ),
  );
  expect(stable(added)).toEqual({
    id: 1,
    ticketId: 1,
    author: "Claude",
    body: "Blocked on the parser",
    created: "<time>",
  });
  return place;
}

describe("inbox", () => {
  test("--inbox flags the comment; inbox list shows the unread items, newest first", async () => {
    const place = await flagged();
    const items = ok(await run(["inbox", "list", "--json"], place));
    expect(stable(items)).toEqual([
      {
        id: 3,
        author: "Claude",
        body: "Blocked on the parser",
        about: { kind: "ticket-comment", ticketId: 1, commentId: 1 },
        read: null,
        created: "<time>",
      },
      {
        id: 2,
        author: "Claude",
        body: "Still waiting.\n\nSecond paragraph.\n",
        about: { kind: "page-thread", threadId: 1, commentId: 3, pageId: 1, pageName: "Guide" },
        read: null,
        created: "<time>",
      },
      {
        id: 1,
        author: "Claude",
        body: "Which file?",
        about: { kind: "page-thread", threadId: 1, commentId: 1, pageId: 1, pageName: "Guide" },
        read: null,
        created: "<time>",
      },
    ]);
    expect(stableText((await run(["inbox", "list"], place)).stdout)).toMatchInlineSnapshot(`
      "3  unread  Claude  ticket #1       Blocked on the parser  <time>
      2  unread  Claude  Guide thread 1  Still waiting.         <time>
      1  unread  Claude  Guide thread 1  Which file?            <time>
      "
    `);
  });

  test("--status keeps the read or unread items, or all of them", async () => {
    const place = await flagged();
    await withHandle(place, async (project) => {
      await markInboxItems(project, { thread: 1 }, true);
    });
    const ids = async (...status: string[]) =>
      (ok(await run(["inbox", "list", ...status, "--json"], place)) as { id: number }[]).map(
        (item) => item.id,
      );
    expect(await ids()).toEqual([3]);
    expect(await ids("--status", "unread")).toEqual([3]);
    expect(await ids("--status", "read")).toEqual([2, 1]);
    expect(await ids("--status", "all")).toEqual([3, 2, 1]);
    const read = ok(await run(["inbox", "list", "--status", "read", "--json"], place)) as {
      read: string;
    }[];
    for (const item of read) expect(item.read).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  test("an empty inbox prints a line saying so", async () => {
    const place = await newProject();
    expect(ok(await run(["inbox", "list", "--json"], place))).toEqual([]);
    expect((await run(["inbox", "list"], place)).stdout).toBe("no inbox items\n");
  });

  test("deleting a flagged comment takes its item away", async () => {
    const place = await flagged();
    ok(await run(["ticket", "comment", "delete", "1", "--json"], place));
    ok(await run(["page-comment", "delete", "1", "--json"], place));
    expect(ok(await run(["inbox", "list", "--status", "all", "--json"], place))).toEqual([]);
  });

  test("errors", async () => {
    const place = await flagged();
    await expectErrorRow(
      {
        name: "unknown status",
        argv: () => ["inbox", "list", "--status", "new"],
        code: "validation",
        rule: "unknown-inbox-status",
      },
      place,
    );
    await expectErrorRow(
      {
        name: "inbox takes no value",
        argv: () => ["ticket", "comment", "add", "1", "--body", "x", "--inbox=yes"],
        code: "usage",
      },
      place,
    );
    await expectErrorRow(
      { name: "no project", argv: () => ["inbox", "list"], code: "no-project" },
      noProject(place),
    );
  });
});
