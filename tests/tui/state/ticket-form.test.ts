import { afterEach, describe, expect, test } from "bun:test";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import { HacopaError } from "../../../src/core/errors.ts";
import { updateTicket } from "../../../src/service/tickets.ts";
import {
  idsOf,
  idsText,
  isEmptyChange,
  newTicketOf,
  parseTags,
  refusalMessage,
  refusedField,
  type TicketFields,
  ticketChangeOf,
  ticketFields,
} from "../../../src/tui/state/ticket-form.ts";
import { closeHandles, loadedApp } from "./helpers.ts";

afterEach(closeHandles);

const TICKET: TicketRecord = {
  id: 4,
  title: "Fix it",
  description: null,
  status: "To do",
  category: "unstarted",
  tags: ["ui", "Web"],
  assignee: "ana",
  milestone: null,
  dependsOn: [],
  created: "2026-11-23T10:00:00.000Z",
  updated: "2026-11-23T10:00:00.000Z",
  etag: "abc123",
};

function fields(change: Partial<TicketFields>): TicketFields {
  return { ...ticketFields(TICKET, []), ...change };
}

describe("the form's fields", () => {
  test("a ticket's values, with no description as empty and the tags joined", () => {
    expect(ticketFields(TICKET, [])).toEqual({
      title: "Fix it",
      description: "",
      status: "To do",
      milestone: "",
      tags: "ui, Web",
      assignee: "ana",
      dependsOn: [],
      blocks: [],
    });
    expect(ticketFields({ ...TICKET, dependsOn: [7, 2] }, []).dependsOn).toEqual([2, 7]);
    expect(ticketFields({ ...TICKET, milestone: "Beta" }, []).milestone).toBe("Beta");
  });

  test("a new ticket starts empty in the starting status", async () => {
    const { app } = await loadedApp(0);
    const statuses = app.getState().project?.statuses ?? [];
    expect(ticketFields(undefined, statuses)).toEqual({
      title: "",
      description: "",
      status: "To do",
      milestone: "",
      tags: "",
      assignee: "",
      dependsOn: [],
      blocks: [],
    });
  });

  test("tags are trimmed, empties dropped and repeats dropped ignoring case, the first spelling kept", () => {
    expect(parseTags(" ui, Web,, UI ,web , api ")).toEqual(["ui", "Web", "api"]);
    expect(parseTags("")).toEqual([]);
    expect(parseTags(" , ")).toEqual([]);
  });

  test("a new ticket's empty description, milestone and assignee are none", () => {
    expect(newTicketOf({ ...fields({}), description: "", assignee: "" })).toEqual({
      title: "Fix it",
      description: null,
      status: "To do",
      milestone: null,
      tags: ["ui", "Web"],
      assignee: null,
      dependsOn: [],
    });
    expect(newTicketOf(fields({ dependsOn: [3, 1] })).dependsOn).toEqual([1, 3]);
    expect(newTicketOf(fields({ milestone: "Beta" })).milestone).toBe("Beta");
  });

  test("ticket ids are one form value, sorted and separated by commas", () => {
    expect(idsText([3, 1, 3])).toBe("1,3");
    expect(idsText([])).toBe("");
    expect(idsOf("3,1")).toEqual([1, 3]);
    expect(idsOf("")).toEqual([]);
  });
});

describe("the change an edit sends", () => {
  test("nothing for unchanged values, the tags in another order or case included", () => {
    expect(isEmptyChange(ticketChangeOf(TICKET, fields({})))).toBe(true);
    expect(isEmptyChange(ticketChangeOf(TICKET, fields({ tags: "web, UI," })))).toBe(true);
  });

  test("only the fields that changed; an empty description or assignee clears it", () => {
    expect(ticketChangeOf(TICKET, fields({ title: "New", assignee: "" }))).toEqual({
      title: "New",
      assignee: null,
    });
    expect(ticketChangeOf(TICKET, fields({ description: "Text", tags: "ui" }))).toEqual({
      description: "Text",
      tags: ["ui"],
    });
    expect(ticketChangeOf({ ...TICKET, description: "Was" }, fields({}))).toEqual({
      description: null,
    });
    expect(ticketChangeOf(TICKET, fields({ status: "Done" }))).toEqual({ status: "Done" });
  });

  test("a milestone set, changed or cleared; an empty one is none", () => {
    expect(ticketChangeOf(TICKET, fields({ milestone: "Beta" }))).toEqual({ milestone: "Beta" });
    const inBeta = { ...TICKET, milestone: "Beta" };
    expect(isEmptyChange(ticketChangeOf(inBeta, fields({ milestone: "Beta" })))).toBe(true);
    expect(ticketChangeOf(inBeta, fields({ milestone: "Gamma" }))).toEqual({ milestone: "Gamma" });
    expect(ticketChangeOf(inBeta, fields({ milestone: "" }))).toEqual({ milestone: null });
  });

  test("the dependencies as a whole set, only when the set differs", () => {
    const depending = { ...TICKET, dependsOn: [2, 5] };
    expect(isEmptyChange(ticketChangeOf(depending, fields({ dependsOn: [5, 2] })))).toBe(true);
    expect(ticketChangeOf(depending, fields({ dependsOn: [5, 3] }))).toEqual({ dependsOn: [3, 5] });
    expect(ticketChangeOf(depending, fields({ dependsOn: [] }))).toEqual({ dependsOn: [] });
  });

  test("a refusal names its field by its rule", () => {
    const refusal = (rule: string) => new HacopaError("validation", "no", { rule });
    expect(refusedField(refusal("ticket-title"))).toBe("title");
    expect(refusedField(refusal("unknown-status"))).toBe("status");
    expect(refusedField(refusal("unknown-milestone"))).toBe("milestone");
    expect(refusedField(refusal("tag-name"))).toBe("tags");
    expect(refusedField(refusal("assignee"))).toBe("assignee");
    expect(refusedField(refusal("cycle"))).toBe("dependsOn");
    expect(refusedField(refusal("self-dependency"))).toBe("dependsOn");
    expect(refusedField(refusal("unknown-dependency"))).toBe("dependsOn");
    expect(refusedField(refusal("theme-name"))).toBeUndefined();
    expect(refusedField(new HacopaError("conflict", "no"))).toBeUndefined();
  });
});

test("a cycle's refusal shows its path with ids and arrows; any other refusal its message", () => {
  const cycle = new HacopaError("validation", "core's wording", {
    rule: "cycle",
    id: 1,
    path: [1, 2, 5, 1],
  });
  expect(refusalMessage(cycle)).toBe(
    "#1 cannot depend on #2: it would make the cycle #1 → #2 → #5 → #1",
  );
  const unknown = new HacopaError("validation", "cannot depend on ticket 9: it does not exist", {
    rule: "unknown-dependency",
    ids: [9],
  });
  expect(refusalMessage(unknown)).toBe("cannot depend on #9: it does not exist");
  const self = new HacopaError("validation", "ticket 4 cannot depend on itself", {
    rule: "self-dependency",
    id: 4,
  });
  expect(refusalMessage(self)).toBe("#4 cannot depend on itself");
});

describe("the form's writes", () => {
  test("a new ticket goes at the end and becomes the selection", async () => {
    const { app } = await loadedApp(2);
    const result = await app.actions.saveNewTicket({ title: "Third" });
    if (result === undefined || !("saved" in result)) throw new Error("not saved");
    const { tickets } = app.getState().project ?? { tickets: [] };
    expect(tickets.at(-1)).toEqual(result.saved);
    expect(app.getState().ticketsPage.selected).toBe(result.saved.id);
  });

  test("a refusal comes back with no notice and nothing written", async () => {
    const { app } = await loadedApp(1);
    const result = await app.actions.saveNewTicket({ title: "x", status: "Nowhere" });
    expect(result !== undefined && "refused" in result && refusedField(result.refused)).toBe(
      "status",
    );
    expect(app.getState().notice).toBeNull();
    expect(app.getState().project?.tickets).toHaveLength(1);
  });

  test("an edit against an old etag is a conflict; reading the ticket again puts it in the state", async () => {
    const { app, handle } = await loadedApp(1);
    const [held] = app.getState().project?.tickets ?? [];
    if (held === undefined) throw new Error("no ticket");
    const elsewhere = await updateTicket(handle, held.id, { title: "X" });
    const result = await app.actions.saveTicket(held.id, { assignee: "ana" }, held.etag);
    expect(result !== undefined && "refused" in result && result.refused.code).toBe("conflict");
    expect(app.getState().project?.tickets[0]).toEqual(held);

    expect(await app.actions.readTicket(held.id)).toEqual(elsewhere);
    expect(app.getState().project?.tickets[0]).toEqual(elsewhere);
    const saved = await app.actions.saveTicket(held.id, { assignee: "ana" }, elsewhere.etag);
    expect(saved !== undefined && "saved" in saved && saved.saved.assignee).toBe("ana");
    expect(app.getState().project?.tickets[0]?.assignee).toBe("ana");
  });

  test("the form's screen carries the ticket it edits, and closes wherever it stands", async () => {
    const { app } = await loadedApp(1);
    app.actions.showPage("tickets");
    const form = app.actions.pushTicketForm(1);
    expect(form).toMatchObject({ kind: "ticket-form", ticketId: 1 });
    expect(app.actions.pushTicketForm().ticketId).toBeUndefined();
    app.actions.closeScreen(form.id);
    expect(app.getState().screens.map((screen) => screen.ticketId)).toEqual([undefined, undefined]);
  });
});

describe("what the ticket blocks", () => {
  test("a new ticket names it, and an edit sends only what was added and taken out", () => {
    expect(newTicketOf(fields({ blocks: [3, 1] })).blocks).toEqual([1, 3]);
    expect(ticketFields(TICKET, [], [7, 2]).blocks).toEqual([2, 7]);
    expect(isEmptyChange(ticketChangeOf(TICKET, fields({ blocks: [2, 5] }), [5, 2]))).toBe(true);
    expect(ticketChangeOf(TICKET, fields({ blocks: [2, 7] }), [2, 5])).toEqual({
      addBlocks: [7],
      removeBlocks: [5],
    });
  });

  test("its refusals show under the Blocks field", () => {
    const cycle = new HacopaError("validation", "x", {
      rule: "blocks-cycle",
      id: 1,
      blocked: 2,
      path: [2, 1, 2],
    });
    expect([refusedField(cycle), refusalMessage(cycle)]).toEqual([
      "blocks",
      "#1 cannot block #2: it would make the cycle #2 → #1 → #2",
    ]);
    const unknown = new HacopaError("validation", "x", { rule: "unknown-blocked", ids: [9] });
    expect([refusedField(unknown), refusalMessage(unknown)]).toEqual([
      "blocks",
      "cannot block #9: it does not exist",
    ]);
  });
});
