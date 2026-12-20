import type { MilestoneRecord } from "../../core/entities/milestone.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { type AskedForm, ask, askForm, confirm } from "../shell/dialogs.tsx";
import type { AppStore, MilestoneSave } from "../state/app-state.ts";
import {
  milestoneTickets,
  refusedMilestoneField,
  ticketCount,
  typedDate,
  typedDescription,
} from "../state/milestones-page.ts";
import { cut, oneLine } from "../widgets/cut.ts";
import { DIALOG_WIDTH } from "../widgets/dialog.tsx";
import type { FormField, FormValues } from "../widgets/form.tsx";

/** The cells of a dialog's body line: the dialog less its border and padding. */
const BODY_WIDTH = DIALOG_WIDTH - 4;
/** The most tickets the delete dialog names; it counts the rest. */
export const TICKETS_SHOWN = 8;

/** The description field's rows in the dialog. */
const DESCRIPTION_ROWS = 6;

const FIELDS: readonly FormField[] = [
  { kind: "text", key: "name", label: "Name" },
  { kind: "text", key: "date", label: "Date", placeholder: "YYYY-MM-DD, or blank for none" },
  { kind: "textarea", key: "description", label: "Description", height: DESCRIPTION_ROWS },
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

interface Typed {
  readonly name: string;
  readonly date: string | null;
  readonly description: string | null;
}

function typed(values: FormValues): Typed {
  return {
    name: String(values.name ?? ""),
    date: typedDate(String(values.date ?? "")),
    description: typedDescription(String(values.description ?? "")),
  };
}

/** Asks for a name, a date and a description and creates the milestone at the end of the order. */
export async function newMilestone(app: AppStore): Promise<void> {
  let saved: MilestoneRecord | undefined;
  await askForm(app, {
    title: "New milestone",
    fields: FIELDS,
    values: { name: "", date: "", description: "" },
    submitLabel: "Create",
    async submit(values) {
      const { name, date, description } = typed(values);
      const result = await app.actions.createMilestone(name, date, description);
      if (result !== undefined && "saved" in result) saved = result.saved;
      return messagesOf(result);
    },
  });
  if (saved !== undefined) app.actions.showNotice(`milestone "${saved.name}" created`);
}

const CONFLICT_BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
];

function valuesOf(milestone: MilestoneRecord): FormValues {
  return {
    name: milestone.name,
    date: milestone.date ?? "",
    description: milestone.description ?? "",
  };
}

/**
 * Opens the form on the milestone as the state holds it, and saves its fields in one write against
 * the etag of the record it loaded. A milestone changed since asks whether to overwrite it, reload the form or
 * keep editing.
 */
export async function editMilestone(app: AppStore, milestone: MilestoneRecord): Promise<void> {
  let loaded = milestone;
  let saved: MilestoneRecord | undefined;
  const save = async (
    change: Typed,
    base: MilestoneRecord,
    form: AskedForm,
  ): Promise<Record<string, string> | undefined> => {
    const result = await app.actions.editMilestone(base.id, change, base.etag);
    if (result !== undefined && "saved" in result) saved = result.saved;
    if (result === undefined || "saved" in result || result.refused.code !== "conflict") {
      return messagesOf(result);
    }
    const answer = await ask(app, {
      title: "Milestone changed",
      body: "The milestone changed after this form loaded it. Overwrite it with the form's values, reload the form with the milestone's values, or keep editing?",
      buttons: CONFLICT_BUTTONS,
      initialButton: "keep",
    });
    if (answer !== "overwrite" && answer !== "reload") return {};
    const fresh = await app.actions.readMilestone(base.id);
    if (fresh === undefined) return {};
    loaded = fresh;
    if (answer === "overwrite") return save(change, fresh, form);
    form.reload(valuesOf(fresh));
    return {};
  };
  await askForm(app, {
    title: "Edit milestone",
    fields: FIELDS,
    values: valuesOf(milestone),
    submitLabel: "Save",
    async submit(values, form) {
      const change = typed(values);
      const same =
        change.name === loaded.name &&
        change.date === loaded.date &&
        change.description === loaded.description;
      if (same) return undefined;
      return save(change, loaded, form);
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
