import type { MouseEvent } from "@opentui/core";
import { useMemo, useRef } from "react";
import { READINESS_ICONS } from "../../core/icons.ts";
import { missingText } from "../../core/plan/filter.ts";
import type { Direction } from "../../core/plan/geometry.ts";
import { cardLabel } from "../../core/plan/geometry.ts";
import { planPicture } from "../../core/plan/picture.ts";
import { READINESS, type Readiness } from "../../core/plan/readiness.ts";
import type { ColourToken } from "../../core/themes/tokens.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import {
  cardUnder,
  clampedPan,
  densityOf,
  geometryOf,
  routesOf,
  selectCard,
  shownCard,
  sized,
  traceShown,
  wheeled,
} from "../state/plan-view.ts";
import { useColours, useIcons } from "../theme.tsx";
import { Canvas, type Painter } from "../widgets/canvas.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { Line, Span, Text } from "../widgets/text.tsx";
import { planScreenNow, shownPlan } from "./plan-commands.ts";

/** Each readiness mark's colour in the legend: ready and blocked have distinct tokens. */
const LEGEND_TOKENS: { readonly [K in Readiness]: ColourToken } = {
  done: "statusComplete",
  "in-progress": "statusStarted",
  ready: "planReady",
  blocked: "planBlocked",
};

const LEGEND_LABELS: { readonly [K in Readiness]: string } = {
  done: "done",
  "in-progress": "in progress",
  ready: "ready",
  blocked: "blocked",
};

/** The least width the plan's name keeps beside the warning of a missing reference. */
const NAME_MIN = 20;

const SCROLL_DIRECTIONS = new Set<string>(["up", "down", "left", "right"]);

function Legend() {
  const colours = useColours();
  const icons = useIcons();
  return (
    <box flexShrink={0} height={1} marginLeft={2}>
      <Text wrap="none" fg={colours.mutedText}>
        {READINESS.map((readiness, index) => [
          index === 0 ? "" : " · ",
          <Span key={readiness} fg={colours[LEGEND_TOKENS[readiness]]}>
            {icons[READINESS_ICONS[readiness]]}
          </Span>,
          ` ${LEGEND_LABELS[readiness]}`,
        ])}
      </Text>
    </box>
  );
}

/**
 * A plan as a graph of cards: its name and the readiness legend, the selected card with what its
 * trace reaches, and the canvas. A screen whose plan is gone is closed by the state.
 */
export function PlanScreen() {
  const app = useAppStore();
  // Read for its changes: the plan, its tickets and the view all come from the state.
  useAppState();
  const { screen } = useScreen();
  const colours = useColours();
  const icons = useIcons();
  const shown = shownPlan(app, screen);
  const pressed = useRef<number | null>(null);

  const graph = shown?.graph;
  const view = shown?.view;
  const painter = useMemo((): Painter | undefined => {
    if (app === undefined || graph === undefined || view === undefined) return undefined;
    return (width, height) => {
      const size = { width, height };
      const geometry = geometryOf(graph, densityOf(graph, view, size));
      const trace = traceShown(graph, view);
      // The commands pan and zoom within the size the canvas was last drawn at.
      const current = planScreenNow(app, screen.id);
      if (current !== undefined) {
        app.actions.setPlanView(screen.id, sized(current.graph, current.view, size));
      }
      return planPicture({
        graph,
        geometry,
        routes: routesOf(geometry, graph),
        trace,
        selected: shownCard(graph, view),
        icons,
        width,
        height,
        ...clampedPan(geometry, view, size),
      });
    };
  }, [app, screen.id, graph, view, icons]);

  if (app === undefined || shown === undefined || graph === undefined || view === undefined) {
    return null;
  }

  /** The plan as the state holds it when the event comes, never as this render saw it. */
  const now = () => planScreenNow(app, screen.id);
  const onMouseDown = (x: number, y: number, event: MouseEvent) => {
    const at = now();
    if (event.button !== 0 || at === undefined) return;
    pressed.current = cardUnder(at.graph, at.view, x, y);
  };
  // Press and release on the same card, so a drag across the plan selects nothing.
  const onMouseUp = (x: number, y: number, event: MouseEvent) => {
    const at = now();
    const card = pressed.current;
    pressed.current = null;
    if (event.button !== 0 || at === undefined || card === null) return;
    if (cardUnder(at.graph, at.view, x, y) !== card) return;
    app.actions.setPlanView(screen.id, selectCard(at.graph, at.view, card));
  };
  const onMouseScroll = (event: MouseEvent) => {
    const direction = event.scroll?.direction;
    const at = now();
    if (direction === undefined || !SCROLL_DIRECTIONS.has(direction) || at === undefined) return;
    const next = wheeled(at.graph, at.view, direction as Direction, event.modifiers.shift);
    app.actions.setPlanView(screen.id, next);
  };

  const card = shownCard(graph, view);
  const ticket = card === null ? undefined : graph.tickets.get(card);
  const trace = traceShown(graph, view);
  const head = card === null || ticket === undefined ? "" : `${cardLabel(card)} ${ticket.title}`;
  const tail =
    card === null || ticket === undefined
      ? ""
      : [
          ...(graph.nodes.get(card)?.outside === true ? ["outside the plan"] : []),
          ...(trace === null
            ? []
            : [`depends on ${trace.needs.length}`, `blocks ${trace.unblocks.length}`]),
        ].join(" · ");
  const suffix = tail === "" ? "" : ` · ${tail}`;
  const missingNotice = missingText(shown.plan?.missing ?? []);
  const missing = missingNotice === "" ? "" : `  ${icons.warning} ${missingNotice}`;

  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <box
        flexDirection="row"
        flexShrink={0}
        height={1}
        paddingLeft={1}
        paddingRight={1}
        overflow="hidden"
      >
        <Line bold grow minWidth={Math.min(lineWidth(shown.name), NAME_MIN)} fg={colours.accent}>
          {shown.name}
        </Line>
        {missing === "" ? null : (
          <Line width={lineWidth(missing)} shrink fg={colours.warning}>
            {missing}
          </Line>
        )}
        <Legend />
      </box>
      <box
        flexDirection="row"
        flexShrink={0}
        height={1}
        paddingLeft={1}
        paddingRight={1}
        overflow="hidden"
      >
        {suffix === "" ? (
          <Line grow fg={colours.mutedText}>
            {head}
          </Line>
        ) : (
          <>
            <Line width={lineWidth(head)} shrink fg={colours.mutedText}>
              {head}
            </Line>
            <Line width={lineWidth(suffix)} fg={colours.mutedText}>
              {suffix}
            </Line>
          </>
        )}
      </box>
      {painter === undefined || graph.layout.nodes.length === 0 ? (
        <box flexGrow={1} paddingLeft={1}>
          <Line fg={colours.mutedText}>The plan holds no tickets</Line>
        </box>
      ) : (
        <Canvas
          painter={painter}
          width="100%"
          flexGrow={1}
          flexBasis={0}
          onMouseDown={onMouseDown}
          onMouseUp={onMouseUp}
          onMouseScroll={onMouseScroll}
        />
      )}
    </box>
  );
}
