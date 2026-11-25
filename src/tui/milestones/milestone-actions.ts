import type { MilestoneRecord } from "../../core/milestone.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { askForm, confirm } from "../shell/dialogs.tsx";
import type { AppStore, MilestoneChange, MilestoneSave } from "../state/app-state.ts";
import {
  milestoneTickets,
  refusedMilestoneField,
  ticketCount,
  typedDate,
} from "../state/milestones-page.ts";
import { cut, oneLine } from "../widgets/cut.ts";
import { DIALOG_WIDTH } from "../widgets/dialog.tsx";
import type { FormField, FormValues } from "../widgets/form.tsx";

/** The cells of a dialog's body line: the dialog less its border and padding. */
const BODY_WIDTH = DIALOG_WIDTH - 4;
/** The most tickets the delete dialog names; it counts the rest. */
export const TICKETS_SHOWN = 8;

const FIELDS: readonly FormField[] = [
  { kind: "text", key: "name", label: "Name" },
  { kind: "text", key: "date", label: "Date", placeholder: "YYYY-MM-DD, or blank for none" },
];

/**
 * The form's messages for what a write came to: none once it is saved, the refusal under its field,
 * or no message for a failure, which the notice shows while the form stays open.
 */
function messagesOf(result: MilestoneSave | undefined): Record<string, string> | undefined {
  if (result === undefined) return {};
  if ("saved" in result) return undefined;
  return { [refusedMilestoneField(result.refused) ?? "name"]: result.refused.message };
}

function typed(values: FormValues): { name: string; date: string | null } {
  return { name: String(values.name ?? ""), date: typedDate(String(values.date ?? "")) };
}

/** Asks for a name and a date and creates the milestone at the end of the order. */
export async function newMilestone(app: AppStore): Promise<void> {
  let saved: MilestoneRecord | undefined;
  await askForm(app, {
    title: "New milestone",
    fields: FIELDS,
    values: { name: "", date: "" },
    submitLabel: "Create",
    async submit(values) {
      const { name, date } = typed(values);
      const result = await app.actions.createMilestone(name, date);
      if (result !== undefined && "saved" in result) saved = result.saved;
      return messagesOf(result);
    },
  });
  if (saved !== undefined) app.actions.showNotice(`milestone "${saved.name}" created`);
}

/**
 * Opens the form on the milestone as the state holds it, and writes only what the form changed from
 * that, so a rename elsewhere stays unless the name is changed here too.
 */
export async function editMilestone(app: AppStore, milestone: MilestoneRecord): Promise<void> {
  let saved: MilestoneRecord | undefined;
  await askForm(app, {
    title: "Edit milestone",
    fields: FIELDS,
    values: { name: milestone.name, date: milestone.date ?? "" },
    submitLabel: "Save",
    async submit(values) {
      const { name, date } = typed(values);
      const change: MilestoneChange = {
        ...(name === milestone.name ? {} : { name }),
        ...(date === milestone.date ? {} : { date }),
      };
      if (Object.keys(change).length === 0) return undefined;
      const result = await app.actions.editMilestone(milestone.id, change);
      if (result !== undefined && "saved" in result) saved = result.saved;
      return messagesOf(result);
    },
  });
  if (saved !== undefined) app.actions.showNotice(`milestone "${saved.name}" saved`);
}

/** What the delete dialog says: the milestone, then how many tickets lose it and which. */
export function deleteQuestion(
  milestone: MilestoneRecord,
  tickets: readonly TicketRecord[],
): string {
  const room = BODY_WIDTH - Bun.stringWidth("Delete ?");
  const question = `Delete ${cut(oneLine(milestone.name), room)}?`;
  if (tickets.length === 0) return `${question}\n\nNo ticket is in it.`;
  const shown = tickets
    .slice(0, TICKETS_SHOWN)
    .map((ticket) => cut(`#${ticket.id} ${oneLine(ticket.title)}`, BODY_WIDTH));
  const more = tickets.length - shown.length;
  return [
    question,
    "",
    `${ticketCount(tickets.length)} will lose the milestone:`,
    ...shown,
    ...(more > 0 ? [`and ${more} more`] : []),
  ].join("\n");
}

/** Asks to delete the milestone, naming the tickets that lose it, and deletes it on yes. */
export async function deleteWithConfirm(app: AppStore, milestone: MilestoneRecord): Promise<void> {
  const tickets = milestoneTickets(app.getState().project?.tickets ?? [], milestone.name);
  const sure = await confirm(app, {
    title: "Delete milestone",
    body: deleteQuestion(milestone, tickets),
    confirmLabel: "Delete",
  });
  if (sure) await app.actions.deleteMilestone(milestone.id);
}
