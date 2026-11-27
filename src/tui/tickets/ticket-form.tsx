import type { ReactiveMatcher } from "@opentui/keymap";
import { useMemo, useRef, useState } from "react";
import { HacopaError } from "../../core/errors.ts";
import type { MilestoneRecord } from "../../core/milestone.ts";
import type { StatusRecord } from "../../core/status.ts";
import { checkTitle, type TicketRecord } from "../../core/ticket.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { ask, confirm } from "../shell/dialogs.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppStore } from "../state/app-state.ts";
import {
  idsOf,
  idsText,
  isEmptyChange,
  newTicketOf,
  refusalMessage,
  refusedField,
  type TicketFields,
  ticketChangeOf,
  ticketFields,
} from "../state/ticket-form.ts";
import { useColours } from "../theme.tsx";
import { Form, type FormField, type FormValues, formChanged } from "../widgets/form.tsx";
import { Line } from "../widgets/text.tsx";
import { pickDependencies } from "./dependency-picker.tsx";

/** Rows of the description field. */
const DESCRIPTION_ROWS = 6;

/** The milestone select's value for no milestone. */
const NO_MILESTONE = "";

const CONFLICT_BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
] as const;

type DependsOnField = Pick<Extract<FormField, { kind: "picker" }>, "describe" | "onOpen">;

function formFields(
  statuses: readonly StatusRecord[],
  milestones: readonly MilestoneRecord[],
  dependsOn: DependsOnField,
): readonly FormField[] {
  return [
    { kind: "text", key: "title", label: "Title" },
    {
      kind: "textarea",
      key: "description",
      label: "Description",
      height: DESCRIPTION_ROWS,
    },
    {
      kind: "select",
      key: "status",
      label: "Status",
      options: statuses.map((status) => ({ value: status.name, label: status.name })),
    },
    {
      kind: "select",
      key: "milestone",
      label: "Milestone",
      options: [
        { value: NO_MILESTONE, label: "None" },
        ...milestones.map((milestone) => ({ value: milestone.name, label: milestone.name })),
      ],
    },
    { kind: "text", key: "tags", label: "Tags", placeholder: "separated by commas" },
    { kind: "text", key: "assignee", label: "Assignee" },
    { kind: "picker", key: "dependsOn", label: "Depends on", ...dependsOn },
  ];
}

/** The picked tickets as `#2 Fix the login, #3 Add tests`; an id the state lacks is unknown. */
function describeDependencies(ids: readonly number[], tickets: readonly TicketRecord[]): string {
  if (ids.length === 0) return "none";
  return ids
    .map((id) => {
      const ticket = tickets.find((each) => each.id === id);
      return `#${id} ${ticket?.title ?? "unknown ticket"}`;
    })
    .join(", ");
}

function valuesOf(fields: TicketFields): FormValues {
  return { ...fields, dependsOn: idsText(fields.dependsOn) };
}

function fieldsOf(values: FormValues): TicketFields {
  const text = (key: string) => {
    const value = values[key];
    return typeof value === "string" ? value : "";
  };
  return {
    title: text("title"),
    description: text("description"),
    status: text("status"),
    milestone: text("milestone"),
    tags: text("tags"),
    assignee: text("assignee"),
    dependsOn: idsOf(text("dependsOn")),
  };
}

/**
 * The page `ticket-form`: a new ticket, or an edit of the ticket its screen names, as the state held
 * it when the form opened. The edit is saved against that record's etag.
 */
export function TicketFormScreen() {
  const app = useAppStore();
  const project = useAppState()?.project ?? undefined;
  const { screen, isTop, active } = useScreen();
  const colours = useColours();
  const { ticketId } = screen;
  // Read once, so a ticket deleted elsewhere leaves the typed values on screen; the save says so.
  const [ticket] = useState(() =>
    ticketId === undefined
      ? undefined
      : app?.getState().project?.tickets.find((each) => each.id === ticketId),
  );
  if (app === undefined || project === undefined) return null;
  if (ticketId !== undefined && ticket === undefined) {
    return <Line fg={colours.mutedText}>{`Ticket ${ticketId} is not in the project.`}</Line>;
  }
  return (
    <TicketForm
      app={app}
      screenId={screen.id}
      opened={ticket}
      statuses={project.statuses}
      milestones={project.milestones}
      isTop={isTop}
      active={active}
    />
  );
}

function TicketForm(props: {
  app: AppStore;
  screenId: number;
  /** The ticket as the form loaded it; undefined for a new ticket. */
  opened: TicketRecord | undefined;
  statuses: readonly StatusRecord[];
  milestones: readonly MilestoneRecord[];
  isTop: boolean;
  active: ReactiveMatcher;
}) {
  const { app, screenId, statuses, milestones, isTop, active } = props;
  const colours = useColours();
  const editing = props.opened?.id;
  // One save at a time; a cancel while one runs does nothing, since its write may still land.
  const busy = useRef(false);
  const shape = useMemo(
    () =>
      formFields(statuses, milestones, {
        describe: (value) =>
          describeDependencies(idsOf(value), app.getState().project?.tickets ?? []),
        onOpen: (value, change) => {
          // Read from the state, not `isTop`: a second click before the next frame finds the picker
          // already on top.
          if (busy.current || app.getState().screens.at(-1)?.id !== screenId) return;
          pickDependencies(app, { editing, picked: idsOf(value) }).then((ids) => {
            if (ids !== undefined && idsText(ids) !== value) change(idsText(ids));
          }, app.actions.showError);
        },
      }),
    [statuses, milestones, app, editing, screenId],
  );
  // Read once: the form saves against the record it loaded, whatever the state holds since.
  const [loaded, setLoaded] = useState(props.opened);
  const [values, setValues] = useState<FormValues>(() =>
    valuesOf(ticketFields(props.opened, statuses)),
  );
  const [openedValues, setOpenedValues] = useState(values);
  // A reload opens the form again on other values, so it is drawn afresh.
  const [generation, setGeneration] = useState(0);
  const [messages, setMessages] = useState<Readonly<Record<string, string>>>({});
  useUnsavedWork(() => formChanged(shape, openedValues, values));

  const close = () => app.actions.closeScreen(screenId);

  const refuse = (error: HacopaError) => {
    const field = refusedField(error);
    const message = refusalMessage(error);
    setMessages(field === undefined ? {} : { [field]: message });
    if (field === undefined) app.actions.showNotice(message, "error");
  };

  const reload = (fresh: TicketRecord) => {
    setLoaded(fresh);
    const reloaded = valuesOf(ticketFields(fresh, app.getState().project?.statuses ?? statuses));
    setValues(reloaded);
    setOpenedValues(reloaded);
    setMessages({});
    setGeneration((was) => was + 1);
  };

  const save = async (fields: TicketFields, base: TicketRecord | undefined): Promise<void> => {
    if (base === undefined) {
      const result = await app.actions.saveNewTicket(newTicketOf(fields));
      if (result === undefined) return;
      if ("refused" in result) return refuse(result.refused);
      close();
      app.actions.showNotice(`ticket ${result.saved.id} created`);
      return;
    }
    const change = ticketChangeOf(base, fields);
    if (isEmptyChange(change)) return close();
    const result = await app.actions.saveTicket(base.id, change, base.etag);
    if (result === undefined) return;
    if ("saved" in result) {
      close();
      app.actions.showNotice(`ticket ${base.id} saved`);
      return;
    }
    if (result.refused.code !== "conflict") return refuse(result.refused);
    const answer = await ask(app, {
      title: "Ticket changed",
      body: `Ticket ${base.id} changed after this form loaded it. Overwrite it with the form's values, reload the form with the ticket's values, or keep editing?`,
      buttons: CONFLICT_BUTTONS,
      initialButton: "keep",
    });
    if (answer !== "overwrite" && answer !== "reload") return;
    const fresh = await app.actions.readTicket(base.id);
    if (fresh === undefined) return;
    if (answer === "reload") return reload(fresh);
    setLoaded(fresh);
    return save(fields, fresh);
  };

  const submit = (submitted: FormValues) => {
    if (busy.current) return;
    const fields = fieldsOf(submitted);
    try {
      checkTitle(fields.title);
    } catch (error) {
      if (error instanceof HacopaError) return refuse(error);
      throw error;
    }
    // An earlier refusal would show again after this submit, whatever the save comes to.
    setMessages({});
    busy.current = true;
    save(fields, loaded)
      .catch(app.actions.showError)
      .finally(() => {
        busy.current = false;
      });
  };

  const cancel = (changed: boolean) => {
    if (busy.current) return;
    if (!changed) return close();
    confirm(app, {
      title: "Discard the changes?",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
    }).then((yes) => {
      if (yes) close();
    }, app.actions.showError);
  };

  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0} gap={1}>
      <Line fg={colours.accent}>
        {loaded === undefined ? "New ticket" : `Edit ticket #${loaded.id}`}
      </Line>
      <Form
        key={generation}
        fields={shape}
        values={values}
        onChange={(key, value) => setValues((was) => ({ ...was, [key]: value }))}
        messages={messages}
        onSubmit={submit}
        onCancel={cancel}
        submitLabel="Save"
        cancelLabel="Cancel"
        focused={isTop}
        active={active}
      />
    </box>
  );
}
