import { useMemo, useRef, useState } from "react";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { useAppState } from "../shell/app-slot.tsx";
import { askWith, type DialogPlace } from "../shell/dialogs.tsx";
import type { AppStore } from "../state/app-state.ts";
import {
  dependencyGraph,
  type FormLinks,
  formGraph,
  type LinkDirection,
  NEW_TICKET,
  pickerTickets,
  rankTickets,
  refusalReason,
  refusedLinks,
} from "../state/dependency-picker.ts";
import { useColours, useIcons } from "../theme.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { Palette } from "../widgets/palette.tsx";
import { Line } from "../widgets/text.tsx";

/** Cells, borders included. */
const PICKER_WIDTH = 72;

const NO_TICKETS: readonly TicketRecord[] = [];

export interface DependencyPickerSpec {
  /**
   * The list of the ticket form being filled, with the form's unsaved changes, so the two lists
   * cannot close a cycle between them. Unset, as for a plan's tickets, every ticket can be picked.
   */
  readonly link?: FormLinks & { readonly picking: LinkDirection };
  /** The ticket being edited, which the picker does not offer; undefined for a new ticket. */
  readonly editing: number | undefined;
  /** The ids picked when it opens. */
  readonly picked: readonly number[];
  /** The picker's title before the picked count; by default it names the list being filled. */
  readonly title?: string;
  /** Tickets that cannot be picked, with the reason shown on the row (in addition to cycles). */
  readonly unavailable?: ReadonlyMap<number, string>;
}

/**
 * Opens the picker over the screen on top: the ids picked when it is confirmed, sorted, or
 * undefined when it is cancelled.
 */
export function pickDependencies(
  app: AppStore,
  spec: DependencyPickerSpec,
): Promise<number[] | undefined> {
  return askWith<number[]>(app, (place) => <DependencyPicker {...spec} {...place} />);
}

const ticketKey = (ticket: TicketRecord) => ticket.id;

/**
 * The state's tickets but the one being edited and the Done ones the project hides, unless picked
 * as it opens, those first; filtered by id or title. `tab` or a click toggles a ticket, `enter`
 * confirms the picked set (with none ticked and none toggled, the ticket under the cursor), and
 * `escape` cancels. A ticket that would close a cycle is muted with the reason and cannot be
 * picked; one picked already can be dropped.
 */
function DependencyPicker(props: DependencyPickerSpec & DialogPlace<number[]>) {
  const { editing, link, title, unavailable, focused, active, answer } = props;
  const colours = useColours();
  const icons = useIcons();
  const project = useAppState()?.project;
  const tickets = project?.tickets ?? NO_TICKETS;
  const hideDoneBefore = project?.hideDoneBefore ?? null;
  // Read once, so a hidden ticket picked as it opens stays listed after it is dropped.
  const [opened] = useState(() => new Set(props.picked));
  const picking = link?.picking;
  const node = editing ?? NEW_TICKET;
  // Once per graph and opening, not per row and keystroke: what the ticket can reach does not depend
  // on what is picked.
  const graph = useMemo(
    () =>
      link === undefined
        ? undefined
        : formGraph(dependencyGraph(tickets), node, link.picking, link),
    [tickets, node, link],
  );
  const items = useMemo(
    () => pickerTickets(tickets, editing, hideDoneBefore, opened),
    [tickets, editing, hideDoneBefore, opened],
  );
  // A picked id the picker does not list, as of a ticket deleted elsewhere, is neither counted nor
  // kept.
  const known = useMemo(() => new Set(items.map((ticket) => ticket.id)), [items]);
  const blocked = useMemo(
    () =>
      graph === undefined || picking === undefined
        ? new Set<number>()
        : refusedLinks(graph, node, picking),
    [graph, node, picking],
  );
  const idWidth = useMemo(
    () => Math.max(0, ...items.map((ticket) => lineWidth(`#${ticket.id}`))) + 1,
    [items],
  );
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set(props.picked));
  // Two toggles between frames must both see the first.
  const pickedNow = useRef(picked);
  // Once anything was toggled, `enter` keeps what is ticked, even nothing, so a list can be emptied.
  const toggled = useRef(false);

  const toggle = (ticket: TicketRecord): boolean => {
    const was = pickedNow.current;
    if (!was.has(ticket.id) && (blocked.has(ticket.id) || unavailable?.has(ticket.id) === true)) {
      return false;
    }
    const next = new Set(was);
    if (next.has(ticket.id)) next.delete(ticket.id);
    else next.add(ticket.id);
    pickedNow.current = next;
    toggled.current = true;
    setPicked(next);
    return true;
  };

  const confirm = (under: TicketRecord | undefined) => {
    // A field that held only ids deleted since is emptied by enter, not given the cursor's row.
    if (pickedNow.current.size === 0 && !toggled.current && under !== undefined && !toggle(under)) {
      return;
    }
    answer([...pickedNow.current].filter((id) => known.has(id)).sort((a, b) => a - b));
  };

  const list = picking === "blocks" ? "Blocks" : "Depends on";
  const base = title ?? (editing === undefined ? list : `#${editing} ${list.toLowerCase()}`);
  const emptyList =
    editing === undefined && title !== undefined ? "No tickets" : "No other tickets";
  return (
    <box width="100%" height="100%" alignItems="center" paddingTop={1}>
      <Palette<TicketRecord>
        title={`${base} (${[...picked].filter((id) => known.has(id)).length} picked)`}
        placeholder="Filter by id or title"
        empty={items.length === 0 ? emptyList : "No ticket matches"}
        items={items}
        itemKey={ticketKey}
        leading={props.picked}
        rank={rankTickets}
        width={PICKER_WIDTH}
        renderItem={(ticket) => {
          const reason =
            graph !== undefined && picking !== undefined && blocked.has(ticket.id)
              ? refusalReason(graph, node, picking, ticket.id)
              : unavailable?.get(ticket.id);
          const muted = reason === undefined ? undefined : colours.mutedText;
          const end = reason ?? ticket.status;
          return (
            <>
              <Line width={2} fg={muted ?? colours.accent}>
                {picked.has(ticket.id) ? icons.checkboxOn : icons.checkboxOff}
              </Line>
              <Line width={idWidth} fg={colours.mutedText}>{`#${ticket.id}`}</Line>
              <Line grow fg={muted ?? colours.text}>
                {ticket.title}
              </Line>
              <Line
                width={lineWidth(end) + 1}
                shrink
                align="right"
                fg={muted ?? colours[STATUS_TOKENS[ticket.category]]}
              >
                {end}
              </Line>
            </>
          );
        }}
        onToggle={toggle}
        onConfirm={confirm}
        onCancel={() => answer(undefined)}
        focused={focused}
        active={active}
      />
    </box>
  );
}
