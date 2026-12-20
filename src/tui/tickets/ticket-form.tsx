import type { ReactiveMatcher } from "@opentui/keymap";
import { type ReactNode, useMemo, useRef, useState } from "react";
import type { MilestoneRecord } from "../../core/entities/milestone.ts";
import type { StatusRecord } from "../../core/entities/status.ts";
import { checkTitle, type TicketRecord } from "../../core/entities/ticket.ts";
import { HacopaError } from "../../core/errors.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { ask, confirm } from "../shell/dialogs.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppStore } from "../state/app-state.ts";
import { dependentIds, type LinkDirection } from "../state/dependency-picker.ts";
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
import { useLatest } from "../widgets/controls.ts";
import {
  Form,
  type FormField,
  type FormSlots,
  type FormValues,
  formChanged,
} from "../widgets/form.tsx";
import { useScreenSize } from "../widgets/screen-size.ts";
import { Line } from "../widgets/text.tsx";
import { pickDependencies } from "./dependency-picker.tsx";
import { railWidth, WIDE_TICKET_COLUMNS } from "./layout.ts";

/** The milestone select's value for no milestone. */
const NO_MILESTONE = "";

const CONFLICT_BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
] as const;

type LinkField = Pick<Extract<FormField, { kind: "picker" }>, "describe" | "onOpen">;

/** The narrow form's fields as the screen shows them, so `tab` and the arrows go row by row. */
const NARROW_ORDER: readonly string[] = [
  "title",
  "status",
  "assignee",
  "milestone",
  "tags",
  "dependsOn",
  "blocks",
  "description",
];

function formFields(
  statuses: readonly StatusRecord[],
  milestones: readonly MilestoneRecord[],
  dependsOn: LinkField,
  blocks: LinkField,
  wide: boolean,
): readonly FormField[] {
  const fields: FormField[] = [
    { kind: "text", key: "title", label: "Title" },
    { kind: "textarea", key: "description", label: "Description" },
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
    { kind: "text", key: "assignee", label: "Assignee" },
    { kind: "text", key: "tags", label: "Tags", placeholder: "separated by commas" },
    { kind: "picker", key: "dependsOn", label: "Depends on", ...dependsOn },
    { kind: "picker", key: "blocks", label: "Blocks", ...blocks },
  ];
  if (wide) return fields;
  return fields.sort((a, b) => NARROW_ORDER.indexOf(a.key) - NARROW_ORDER.indexOf(b.key));
}

/** What the form's two lists hold that the ticket they were loaded from does not. */
function unsavedLinks(
  fields: TicketFields,
  loaded: { readonly dependsOn: readonly number[]; readonly blocks: readonly number[] },
) {
  const same = idsText(fields.dependsOn) === idsText(loaded.dependsOn);
  return {
    dependsOn: same ? undefined : fields.dependsOn,
    added: fields.blocks.filter((id) => !loaded.blocks.includes(id)),
    removed: loaded.blocks.filter((id) => !fields.blocks.includes(id)),
  };
}

/** The picked tickets as `#2 Fix the login, #3 Add tests`; an id the state lacks is unknown. */
function describeDependencies(ids: readonly number[], tickets: readonly TicketRecord[]): string {
  if (ids.length === 0) return "None";
  return ids
    .map((id) => {
      const ticket = tickets.find((each) => each.id === id);
      return `#${id} ${ticket?.title ?? "unknown ticket"}`;
    })
    .join(", ");
}

/** The label cells before a field on its own row. */
const LABEL = 12;
const TITLE_LABEL = 7;
/** No gap before the field's bar, so a 70-cell title shows whole at 80 columns. */
const NARROW_TITLE_LABEL = 5;
const RAIL_LABEL = 11;
/** The screen rows the wide form takes besides the picked tickets it lists. */
const ROWS_AROUND_PICKED = 18;
/** On a shorter screen the heading gives its row to the form, so Save stays on the page. */
const HEADING_ROWS = 14;
/** With fewer rows than this for the two lists, each stays on its field's own row. */
const FEWEST_LISTED = 2;
/** The most cells the left of the two property columns takes on a narrow screen. */
const NARROW_COLUMN = 41;
/** Its share of a screen too narrow for that. */
const NARROW_SHARE = 0.55;

/** The first `rows` lines, the last of them counting the rest when there are more. */
function capped(lines: readonly string[], rows: number): readonly string[] {
  if (lines.length <= rows) return lines;
  const shown = lines.slice(0, Math.max(0, rows - 1));
  return [...shown, `and ${lines.length - shown.length} more`];
}

/** The two lists cut to the rows there are, a short one leaving its rows to the other. */
function listed(
  dependsOn: readonly string[],
  blocks: readonly string[],
  rows: number,
): readonly [readonly string[], readonly string[]] {
  const first = Math.min(dependsOn.length, Math.max(Math.ceil(rows / 2), rows - blocks.length));
  const second = Math.min(blocks.length, Math.max(1, rows - first));
  return [capped(dependsOn, Math.max(1, first)), capped(blocks, second)];
}

/** The reading layout with its fields: the description on the left, the properties on the right. */
function wideForm(
  slots: FormSlots,
  /** The tickets each list names above its field; undefined when there is no room to list them. */
  picked: readonly [readonly string[], readonly string[]] | undefined,
  width: number,
) {
  const { field, buttons, focusedKey } = slots;
  const inRail = focusedKey !== "title" && focusedKey !== "description";
  return (
    <>
      <box flexDirection="column" flexShrink={0} zIndex={focusedKey === "title" ? 1 : 0}>
        {field("title", { labelWidth: TITLE_LABEL })}
        <box height={1} />
      </box>
      <box flexDirection="row" flexGrow={1} flexBasis={0} minHeight={0} zIndex={inRail ? 1 : 0}>
        <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0}>
          {field("description", { heading: true, grow: true })}
        </box>
        <RailColumn width={width}>
          {field("status", { labelWidth: RAIL_LABEL })}
          {field("milestone", { labelWidth: RAIL_LABEL })}
          {field("assignee", { labelWidth: RAIL_LABEL })}
          {field("tags", { labelWidth: RAIL_LABEL })}
          <box height={1} flexShrink={1} />
          {(["dependsOn", "blocks"] as const).map((key, index) =>
            picked === undefined ? (
              <box key={key} flexDirection="column" flexShrink={0}>
                {field(key, { labelWidth: RAIL_LABEL })}
              </box>
            ) : (
              <box key={key} flexDirection="column" flexShrink={0}>
                {field(key, {
                  heading: true,
                  above: picked[index]?.map((line) => <Line key={line}>{line}</Line>),
                })}
              </box>
            ),
          )}
          <box flexGrow={1} />
          {buttons}
        </RailColumn>
      </box>
    </>
  );
}

function RailColumn(props: { width: number; children: ReactNode }) {
  const colours = useColours();
  return (
    <box
      flexDirection="column"
      // The border and the padding stand outside the column's own cells.
      width={props.width + 2}
      flexShrink={0}
      marginLeft={1}
      border={["left"]}
      borderColor={colours.border}
      paddingLeft={1}
    >
      {props.children}
    </box>
  );
}

/** The properties above the description, two to a row. */
function narrowForm(slots: FormSlots, width: number) {
  const { field, buttons, focusedKey } = slots;
  const column = Math.min(NARROW_COLUMN, Math.ceil(width * NARROW_SHARE));
  const pair = (left: string, right: string) => (
    <box
      flexDirection="row"
      flexShrink={0}
      zIndex={focusedKey === left || focusedKey === right ? 1 : 0}
    >
      <box
        flexDirection="column"
        width={column}
        flexShrink={1}
        paddingRight={2}
        zIndex={focusedKey === left ? 1 : 0}
      >
        {field(left, { labelWidth: LABEL })}
      </box>
      <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0}>
        {field(right, { labelWidth: LABEL - 2 })}
      </box>
    </box>
  );
  return (
    <>
      <box flexDirection="column" flexShrink={0} zIndex={focusedKey === "title" ? 1 : 0}>
        {field("title", { labelWidth: NARROW_TITLE_LABEL })}
      </box>
      {pair("status", "assignee")}
      {pair("milestone", "tags")}
      {field("dependsOn", { labelWidth: LABEL })}
      {field("blocks", { labelWidth: LABEL })}
      <box height={1} flexShrink={1} />
      {field("description", { heading: true, grow: true })}
      {buttons}
    </>
  );
}

function valuesOf(fields: TicketFields): FormValues {
  return { ...fields, dependsOn: idsText(fields.dependsOn), blocks: idsText(fields.blocks) };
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
    blocks: idsOf(text("blocks")),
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
  const editing = props.opened?.id;
  const colours = useColours();
  const { width, height } = useScreenSize();
  const wide = width >= WIDE_TICKET_COLUMNS;
  const listRows = height - ROWS_AROUND_PICKED;
  const listsPicked = wide && listRows >= FEWEST_LISTED;
  // One save at a time; a cancel while one runs does nothing, since its write may still land.
  const busy = useRef(false);
  /** The tickets that depend on `id`, as the state has them. */
  const dependents = (id: number | undefined) =>
    id === undefined ? [] : dependentIds(app.getState().project?.tickets ?? [], id);

  // Read once: the form saves against the record it loaded, whatever the state holds since.
  const [loaded, setLoaded] = useState(props.opened);
  const [loadedBlocks, setLoadedBlocks] = useState(() => dependents(props.opened?.id));
  const [values, setValues] = useState<FormValues>(() =>
    valuesOf(ticketFields(props.opened, statuses, loadedBlocks)),
  );
  // The pickers read the form's lists, and what they started from, as they are when they open.
  const latestValues = useLatest(values);
  const latestLoaded = useLatest({ dependsOn: loaded?.dependsOn ?? [], blocks: loadedBlocks });
  const shape = useMemo(() => {
    const linkField = (picking: LinkDirection): LinkField => ({
      // Beside the description the picked tickets are listed above the field, which then only says
      // what it does.
      describe: (value) => {
        if (listsPicked) return idsOf(value).length === 0 ? "Add…" : "Change…";
        return describeDependencies(idsOf(value), app.getState().project?.tickets ?? []);
      },
      onOpen: (value, change) => {
        // Read from the state, not `isTop`: a second click before the next frame finds the picker
        // already on top.
        if (busy.current || app.getState().screens.at(-1)?.id !== screenId) return;
        pickDependencies(app, {
          editing,
          picked: idsOf(value),
          link: { picking, ...unsavedLinks(fieldsOf(latestValues.current), latestLoaded.current) },
        }).then((ids) => {
          if (ids !== undefined && idsText(ids) !== value) change(idsText(ids));
        }, app.actions.showError);
      },
    });
    return formFields(statuses, milestones, linkField("dependsOn"), linkField("blocks"), wide);
  }, [statuses, milestones, app, editing, screenId, listsPicked, wide, latestValues, latestLoaded]);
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
    const blocks = dependents(fresh.id);
    setLoadedBlocks(blocks);
    const reloaded = valuesOf(
      ticketFields(fresh, app.getState().project?.statuses ?? statuses, blocks),
    );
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
      app.actions.showNotice(`#${result.saved.id} created`);
      return;
    }
    const change = ticketChangeOf(base, fields, loadedBlocks);
    if (isEmptyChange(change)) return close();
    const result = await app.actions.saveTicket(base.id, change, base.etag);
    if (result === undefined) return;
    if ("saved" in result) {
      close();
      app.actions.showNotice(`#${base.id} saved`);
      return;
    }
    if (result.refused.code !== "conflict") return refuse(result.refused);
    const answer = await ask(app, {
      title: "Ticket changed",
      body: `#${base.id} changed after this form loaded it. Overwrite it with the form's values, reload the form with the ticket's values, or keep editing?`,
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

  const named = (value: unknown) =>
    idsOf(typeof value === "string" ? value : "").map((id) => {
      const ticket = app.getState().project?.tickets.find((each) => each.id === id);
      return `#${id} ${ticket?.title ?? "unknown ticket"}`;
    });
  // A refusal's message wraps under its field, and the lists give it those rows.
  const messageRows = Object.values(messages).reduce(
    (rows, message) => rows + Math.ceil(message.length / (railWidth(width) - 4)),
    0,
  );
  const picked = listsPicked
    ? listed(named(values.dependsOn), named(values.blocks), listRows - messageRows)
    : undefined;

  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      {height < HEADING_ROWS ? null : (
        <Line bold fg={colours.accent}>
          {loaded === undefined ? "New ticket" : `Edit #${loaded.id}`}
        </Line>
      )}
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
        arrange={(slots) =>
          wide ? wideForm(slots, picked, railWidth(width)) : narrowForm(slots, width)
        }
      />
    </box>
  );
}
