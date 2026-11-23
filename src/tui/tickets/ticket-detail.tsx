import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useMemo, useRef, useState } from "react";
import { STATUS_ICONS } from "../../core/icons.ts";
import { localDateTime } from "../../core/local-time.ts";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppStore } from "../state/app-state.ts";
import { rankPositions } from "../state/tickets.ts";
import { useColours, useIcons } from "../theme.tsx";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { List } from "../widgets/list.tsx";
import { ScrollText } from "../widgets/scroll-text.tsx";
import { Line, Span, Text } from "../widgets/text.tsx";
import { openTicket } from "./commands.ts";
import { TICKET_DETAILS, type TicketDetailControl } from "./detail-commands.ts";

/** The most dependency rows shown at once; the list scrolls past them. */
const DEPENDENCY_ROWS = 6;
/** The width of the labels in the header block. */
const LABEL = 10;

type Part = "description" | "dependencies";

/** One row of the "Depends on" list: the ticket, or only its id when the state does not hold it. */
interface Dependency {
  readonly id: number;
  readonly ticket: TicketRecord | undefined;
}

function ticketOf(
  tickets: readonly TicketRecord[],
  id: number | undefined,
): TicketRecord | undefined {
  const at = id === undefined ? undefined : rankPositions(tickets).get(id);
  return at === undefined ? undefined : tickets[at];
}

/**
 * The detail of the ticket the screen names, from the app state, so a refresh shows its new
 * values. A detail whose ticket is gone is closed by the state.
 */
export function TicketDetail() {
  const app = useAppStore();
  const state = useAppState();
  const { screen, isTop, active } = useScreen();
  const tickets = state?.project?.tickets;
  const ticket = tickets === undefined ? undefined : ticketOf(tickets, screen.ticketId);
  if (app === undefined || tickets === undefined || ticket === undefined) return null;
  return <Detail app={app} ticket={ticket} tickets={tickets} isTop={isTop} active={active} />;
}

function Detail(props: {
  app: AppStore;
  ticket: TicketRecord;
  tickets: readonly TicketRecord[];
  isTop: boolean;
  active: ReactiveMatcher;
}) {
  const { app, ticket, tickets, isTop, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const page = useRef<BoxRenderable | null>(null);
  const [part, setPart] = useState<Part>("description");
  const [cursor, setCursor] = useState<number | undefined>(undefined);

  const dependencies: readonly Dependency[] = ticket.dependsOn.map((id) => ({
    id,
    ticket: ticketOf(tickets, id),
  }));
  // With no dependencies left the list cannot hold focus, and it does not take it back when one
  // comes again.
  if (dependencies.length === 0 && part !== "description") setPart("description");
  const shownPart: Part = dependencies.length === 0 ? "description" : part;
  const shownCursor = dependencies.some((row) => row.id === cursor) ? cursor : dependencies[0]?.id;
  const latest = useLatest({ dependencies, part: shownPart, cursor: shownCursor });

  const control = useMemo<TicketDetailControl>(
    () => ({
      hasDependencies: () => latest.current.dependencies.length > 0,
      nextPart() {
        setPart(latest.current.part === "description" ? "dependencies" : "description");
      },
      dependencyToOpen() {
        const { dependencies: rows, part: from, cursor: at } = latest.current;
        if (from !== "dependencies") return undefined;
        return rows.find((each) => each.id === at)?.ticket?.id;
      },
      open: (id) => openTicket(app, id),
    }),
    [app, latest],
  );
  useControl(TICKET_DETAILS, page, control);
  const openable =
    shownPart === "dependencies"
      ? dependencies.find((each) => each.id === shownCursor)?.ticket?.id
      : undefined;
  useAvailabilityReport(`${dependencies.length > 0} ${openable}`);

  const statusColour = colours[STATUS_TOKENS[ticket.category]];
  const label = (text: string) => <Span fg={colours.mutedText}>{text.padEnd(LABEL)}</Span>;
  const none = <Span fg={colours.mutedText}>none</Span>;

  return (
    <box ref={page} flexDirection="column" flexGrow={1} flexBasis={0}>
      <box flexDirection="column" flexShrink={0}>
        <Text bold>{`#${ticket.id} ${ticket.title}`}</Text>
        <Text>
          {label("Status")}
          <Span
            fg={statusColour}
          >{`${icons[STATUS_ICONS[ticket.category]]} ${ticket.status}`}</Span>
        </Text>
        <Text>
          {label("Tags")}
          {ticket.tags.length === 0 ? none : ticket.tags.join(", ")}
        </Text>
        <Text>
          {label("Assignee")}
          {ticket.assignee ?? none}
        </Text>
        <Text>
          {label("Created")}
          {localDateTime(ticket.created)}
        </Text>
        <Text>
          {label("Updated")}
          {localDateTime(ticket.updated)}
        </Text>
      </box>
      <ScrollText
        title="Description"
        text={ticket.description ?? "No description"}
        {...(ticket.description === null ? { fg: colours.mutedText } : {})}
        focused={isTop && shownPart === "description"}
        onFocusRequest={() => setPart("description")}
        active={active}
      />
      <box flexShrink={0} height={Math.max(1, Math.min(dependencies.length, DEPENDENCY_ROWS)) + 2}>
        <List
          title="Depends on"
          items={dependencies}
          itemKey={(row) => row.id}
          renderItem={(row) => <DependencyRow row={row} />}
          cursor={shownCursor}
          onCursorChange={(key) => setCursor(Number(key))}
          empty="None"
          focused={isTop && shownPart === "dependencies"}
          onFocusRequest={() => {
            if (latest.current.dependencies.length > 0) setPart("dependencies");
          }}
          active={active}
        />
      </box>
    </box>
  );
}

function DependencyRow({ row }: { row: Dependency }) {
  const colours = useColours();
  const icons = useIcons();
  const { ticket } = row;
  if (ticket === undefined) {
    return <Line grow fg={colours.mutedText}>{`#${row.id} unknown ticket`}</Line>;
  }
  const status = ` ${icons[STATUS_ICONS[ticket.category]]} ${ticket.status}`;
  return (
    <>
      <Line grow>{`#${ticket.id} ${ticket.title}`}</Line>
      <Line width={lineWidth(status)} shrink fg={colours[STATUS_TOKENS[ticket.category]]}>
        {status}
      </Line>
    </>
  );
}
