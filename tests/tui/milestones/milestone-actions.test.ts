import { expect, test } from "bun:test";
import type { MilestoneRecord } from "../../../src/core/entities/milestone.ts";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import { deleteQuestion, TICKETS_SHOWN } from "../../../src/tui/milestones/milestone-actions.ts";

const ALPHA: MilestoneRecord = {
  id: 1,
  name: "Alpha",
  description: null,
  date: null,
  position: 0,
  tickets: 0,
  complete: 0,
  etag: "AAAAAA",
};

function tickets(count: number): TicketRecord[] {
  return Array.from(
    { length: count },
    (_, at) => ({ id: at + 1, title: `T${at + 1}` }) as TicketRecord,
  );
}

test("the delete question names the tickets that lose the milestone, and counts those past the most shown", () => {
  expect(deleteQuestion(ALPHA, [])).toBe("Delete Alpha?\n\nNo ticket is in it.");
  expect(deleteQuestion(ALPHA, tickets(1)).split("\n")).toEqual([
    "Delete Alpha?",
    "",
    "1 ticket will lose the milestone:",
    "#1 T1",
  ]);
  const many = deleteQuestion(ALPHA, tickets(TICKETS_SHOWN + 3)).split("\n");
  expect(many[2]).toBe(`${TICKETS_SHOWN + 3} tickets will lose the milestone:`);
  expect(many.slice(3, -1)).toHaveLength(TICKETS_SHOWN);
  expect(many.at(-1)).toBe("and 3 more");
});

test("a name or a title too long for the dialog is cut to one line", () => {
  const long = { ...ALPHA, name: "N".repeat(80) };
  const [question = ""] = deleteQuestion(long, []).split("\n");
  expect(Bun.stringWidth(question)).toBeLessThanOrEqual(46);
  expect(question).toEndWith("…?");
  const [ticket] = [{ id: 1, title: `Line\n${"x".repeat(80)}` } as TicketRecord];
  const line = deleteQuestion(ALPHA, [ticket as TicketRecord]).split("\n")[3] ?? "";
  expect(line).toStartWith("#1 Line ");
  expect(Bun.stringWidth(line)).toBe(46);
});
