import type { ReactiveMatcher } from "@opentui/keymap";
import { STATUS_ICONS } from "../../core/icons.ts";
import { localDateTime } from "../../core/local-time.ts";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { useColours, useIcons } from "../theme.tsx";
import { Chips } from "../widgets/chips.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { List } from "../widgets/list.tsx";
import { Line } from "../widgets/text.tsx";

/** One linked ticket: the ticket, or only its id when not held. */
export interface Dependency {
  readonly id: number;
  readonly ticket: TicketRecord | undefined;
}

/** One group of linked tickets and where its cursor and focus are. */
export interface Links {
  readonly rows: readonly Dependency[];
  readonly cursor: number | undefined;
  readonly onCursorChange: (id: number) => void;
  readonly focused: boolean;
  readonly onFocusRequest: () => void;
}

/** `#4`, or `#4 +2` when more dependencies than one are not done; undefined when all are. */
export function blockedBy(dependencies: readonly Dependency[]): string | undefined {
  const unmet = dependencies.filter(
    (row) => row.ticket !== undefined && row.ticket.category !== "complete",
  );
  const [first] = unmet;
  if (first === undefined) return undefined;
  return unmet.length === 1 ? `#${first.id}` : `#${first.id} +${unmet.length - 1}`;
}

const tagText = (tags: readonly string[]) => tags.map((tag) => `#${tag}`).join(" ");

const SEPARATOR = " · ";

/** The properties on one line, for a narrow screen; the status and the blocker stay whole. */
export function MetaLine(props: {
  readonly ticket: TicketRecord;
  readonly blocked: string | undefined;
  readonly width: number;
}) {
  const { ticket, blocked, width } = props;
  const colours = useColours();
  const icons = useIcons();
  const parts = [
    {
      key: "status",
      text: `${icons[STATUS_ICONS[ticket.category]]} ${ticket.status}`,
      fg: colours[STATUS_TOKENS[ticket.category]],
      whole: true,
    },
    ...(blocked === undefined
      ? []
      : [
          {
            key: "blocked",
            text: `blocked by ${blocked}`,
            fg: colours.warning,
            bold: true,
            whole: true,
          },
        ]),
    ...(ticket.milestone === null
      ? []
      : [{ key: "milestone", text: ticket.milestone, fg: colours.text, gives: true }]),
    ...(ticket.assignee === null
      ? []
      : [{ key: "assignee", text: `@${ticket.assignee}`, fg: colours.text }]),
    ...(ticket.tags.length === 0
      ? []
      : [{ key: "tags", text: tagText(ticket.tags), fg: colours.mutedText }]),
  ];
  const used =
    parts.reduce((cells, part) => cells + lineWidth(part.text), 0) +
    lineWidth(SEPARATOR) * (parts.length - 1);
  const updated = `updated ${localDateTime(ticket.updated).slice(5)}`;
  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      {parts.flatMap((part, index) => [
        ...(index === 0
          ? []
          : [
              <Line key={`${part.key}-before`} width={3} fg={colours.mutedText}>
                {SEPARATOR}
              </Line>,
            ]),
        <Line
          key={part.key}
          width={lineWidth(part.text)}
          fg={part.fg}
          {...("bold" in part ? { bold: true } : {})}
          {...("gives" in part ? { shrinkTo: 8 } : { shrink: !("whole" in part) })}
        >
          {part.text}
        </Line>,
      ])}
      {used + lineWidth(updated) + 2 <= width ? (
        <Line grow align="right" fg={colours.mutedText}>
          {updated}
        </Line>
      ) : null}
    </box>
  );
}

const CHIP_LABEL = 12;

/** A group of linked tickets as chips of ids, for a narrow screen. */
export function LinkChips(props: {
  readonly label: string;
  readonly links: Links;
  readonly width: number;
  readonly maxRows: number;
  readonly active: ReactiveMatcher;
}) {
  const { links } = props;
  const colours = useColours();
  const icons = useIcons();
  return (
    <Chips
      label={props.label}
      labelWidth={CHIP_LABEL}
      width={props.width}
      maxRows={props.maxRows}
      chips={links.rows.map(({ id, ticket }) =>
        ticket === undefined
          ? { key: id, mark: "?", markColour: colours.mutedText, text: `#${id}` }
          : {
              key: id,
              mark: icons[STATUS_ICONS[ticket.category]],
              markColour: colours[STATUS_TOKENS[ticket.category]],
              text: `#${id}`,
            },
      )}
      cursor={links.cursor}
      onCursorChange={(key) => links.onCursorChange(Number(key))}
      focused={links.focused}
      onFocusRequest={links.onFocusRequest}
      active={props.active}
    />
  );
}

/** The title and status of the chip under the cursor, which the chip has no room for. */
export function LinkPreview({ links }: { readonly links: Links }) {
  const colours = useColours();
  const row = links.rows.find((each) => each.id === links.cursor);
  if (row === undefined) return null;
  const { id, ticket } = row;
  return (
    <box paddingLeft={CHIP_LABEL} flexShrink={0}>
      <Line fg={colours.focus}>
        {ticket === undefined
          ? `#${id} unknown ticket`
          : `#${id} ${ticket.title} (${ticket.status})`}
      </Line>
    </box>
  );
}

const FIELD_LABEL = 11;

function Field(props: {
  readonly label: string;
  readonly value: string;
  readonly fg?: string;
  readonly bold?: boolean;
}) {
  const colours = useColours();
  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      <Line width={FIELD_LABEL} fg={colours.mutedText}>
        {props.label}
      </Line>
      <Line grow fg={props.fg ?? colours.text} bold={props.bold === true}>
        {props.value}
      </Line>
    </box>
  );
}

function LinkRow({ row }: { readonly row: Dependency }) {
  const colours = useColours();
  const icons = useIcons();
  const { id, ticket } = row;
  if (ticket === undefined) {
    return <Line grow fg={colours.mutedText}>{`? #${id} unknown ticket`}</Line>;
  }
  return (
    <>
      <Line width={2} fg={colours[STATUS_TOKENS[ticket.category]]}>
        {icons[STATUS_ICONS[ticket.category]]}
      </Line>
      <Line grow>{`#${id} ${ticket.title}`}</Line>
    </>
  );
}

function LinkList(props: {
  readonly label: string;
  readonly links: Links;
  readonly tight: boolean;
  readonly active: ReactiveMatcher;
}) {
  const { links } = props;
  const colours = useColours();
  const count = links.rows.length;
  return (
    <box flexDirection="column" flexShrink={count} minHeight={2} marginTop={props.tight ? 0 : 1}>
      <Line bold fg={links.focused ? colours.focus : colours.accent}>
        {`${props.label} ${count}`}
      </Line>
      <box flexDirection="column" height={count} flexShrink={1} minHeight={1}>
        <List
          items={links.rows}
          itemKey={(row) => row.id}
          renderItem={(row) => <LinkRow row={row} />}
          cursor={links.cursor}
          onCursorChange={(key) => links.onCursorChange(Number(key))}
          focused={links.focused}
          onFocusRequest={links.onFocusRequest}
          active={props.active}
        />
      </box>
    </box>
  );
}

/** The properties and the linked tickets beside the description, on a wide screen. */
export function TicketRail(props: {
  readonly ticket: TicketRecord;
  readonly needs: Links;
  readonly blocks: Links;
  readonly width: number;
  /** A short screen: the times and the gaps give their rows to the linked tickets. */
  readonly tight: boolean;
  readonly active: ReactiveMatcher;
}) {
  const { ticket, needs, blocks, tight, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const blocked = blockedBy(needs.rows);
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
      overflow="hidden"
    >
      <Field
        label="Status"
        value={`${icons[STATUS_ICONS[ticket.category]]} ${ticket.status}`}
        fg={colours[STATUS_TOKENS[ticket.category]]}
      />
      {blocked === undefined ? null : (
        <Field label="" value={`blocked by ${blocked}`} fg={colours.warning} bold />
      )}
      {ticket.milestone === null ? null : <Field label="Milestone" value={ticket.milestone} />}
      {ticket.assignee === null ? null : <Field label="Assignee" value={`@${ticket.assignee}`} />}
      {ticket.tags.length === 0 ? null : <Field label="Tags" value={ticket.tags.join(", ")} />}
      {tight ? null : (
        <>
          <Field label="Updated" value={localDateTime(ticket.updated)} />
          <Field label="Created" value={localDateTime(ticket.created)} fg={colours.mutedText} />
        </>
      )}
      {needs.rows.length === 0 ? null : (
        <LinkList label="Depends on" links={needs} tight={tight} active={active} />
      )}
      {blocks.rows.length === 0 ? null : (
        <LinkList label="Blocks" links={blocks} tight={tight} active={active} />
      )}
    </box>
  );
}
