import type { BoxRenderable } from "@opentui/core";
import { useEffect, useMemo, useRef } from "react";
import { rankMatches } from "../../core/match.ts";
import type { AvailableCommand } from "../commands/available.ts";
import { useCommandContext } from "../commands/layers.tsx";
import type { AppState, AppStore } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import { openTicket } from "../tickets/commands.ts";
import { useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { Palette } from "../widgets/palette.tsx";
import { Line } from "../widgets/text.tsx";
import { useAppStore } from "./app-slot.tsx";
import { commandListOf } from "./command-lists.ts";
import { useScreen } from "./screen-place.tsx";

/**
 * The most matches a query lists, best first: past them a query names its target better than a
 * scroll finds it, and a list of every ticket would cost a frame on each key.
 */
export const MOST_MATCHES = 200;

/** What the palette lists: a command, or a thing of the project to open. */
type Entry =
  | { readonly kind: "command"; readonly command: AvailableCommand }
  | {
      readonly kind: "ticket" | "page" | "milestone" | "plan";
      readonly id: number;
      readonly name: string;
    };

const textsOf = (entry: Entry): readonly string[] =>
  entry.kind === "command"
    ? [entry.command.spec.title, entry.command.spec.id]
    : entry.kind === "ticket"
      ? [`#${entry.id}`, entry.name]
      : [entry.name];
const keyOf = (entry: Entry) =>
  entry.kind === "command" ? `command ${entry.command.spec.id}` : `${entry.kind} ${entry.id}`;
const labelOf = (entry: Entry) =>
  entry.kind === "command"
    ? entry.command.spec.title
    : entry.kind === "ticket"
      ? `#${entry.id} ${entry.name}`
      : entry.name;
/** What the right column shows: a command's key, or what kind of thing the row opens. */
const sideOf = (entry: Entry) =>
  entry.kind === "command" ? (entry.command.keys[0] ?? "") : entry.kind;

function projectEntries(project: AppState["project"]): Entry[] {
  if (project === null) return [];
  return [
    ...project.tickets.map((ticket) => ({
      kind: "ticket" as const,
      id: ticket.id,
      name: ticket.title,
    })),
    ...project.pages
      .filter((page) => !page.archived)
      .map((page) => ({ kind: "page" as const, id: page.id, name: page.name })),
    ...project.milestones.map((milestone) => ({
      kind: "milestone" as const,
      id: milestone.id,
      name: milestone.name,
    })),
    ...project.plans.map((plan) => ({ kind: "plan" as const, id: plan.id, name: plan.name })),
  ];
}

/** Opens what the entry names, over the screen that was under the palette. */
function openEntry(app: AppStore, entry: Exclude<Entry, { kind: "command" }>): void {
  if (entry.kind === "ticket") openTicket(app, entry.id);
  else if (entry.kind === "page") app.actions.pushDoc(entry.id);
  else if (entry.kind === "milestone") app.actions.pushMilestone(entry.id);
  else app.actions.pushPlan(entry.id);
}

/**
 * The `palette` screen: the commands that could run when it opened, each with its key, and once a
 * query is typed the project's tickets (by `#id` or title), pages, milestones and plans, all ranked
 * by the one match order. `enter` closes it, then runs the chosen command, or opens the chosen
 * thing, on the screen that was under it.
 */
export function CommandPaletteScreen() {
  const app = useAppStore();
  const context = useCommandContext();
  const colours = useColours();
  const { screen, isTop, active } = useScreen();
  const commands = app === undefined ? undefined : commandListOf(app, screen.id);
  // Read once, as the commands are: what the palette offers is what there was as it opened.
  const project = useMemo(() => app?.getState().project ?? null, [app]);
  const entries = useMemo(
    (): readonly Entry[] => [
      ...(commands ?? []).map((command) => ({ kind: "command" as const, command })),
      ...projectEntries(project),
    ],
    [commands, project],
  );
  const rank = useMemo(
    () => (query: string, items: readonly Entry[]) =>
      query.trim() === ""
        ? items.filter((entry) => entry.kind === "command")
        : rankMatches(query, items, textsOf).slice(0, MOST_MATCHES),
    [],
  );
  const sideWidth = useMemo(
    () => Math.max(0, ...entries.map((entry) => lineWidth(sideOf(entry)))),
    [entries],
  );
  const area = useRef<BoxRenderable | null>(null);
  const chosen = useRef<(() => void) | undefined>(undefined);
  const latestContext = useLatest(context);
  // While the palette's field is mounted it holds focus, which turns off every layer but the field
  // layers: the chosen command runs once the palette has gone and the screen below has focus again.
  useEffect(
    () => () => {
      const run = chosen.current;
      chosen.current = undefined;
      run?.();
    },
    [],
  );
  if (app === undefined || commands === undefined) return null;

  const close = () => {
    if (app.getState().screens.at(-1)?.id !== screen.id) return false;
    // A removed field keeps focus until the renderer destroys it, after the effects have run.
    const { renderer } = latestContext.current;
    for (let at = renderer.currentFocusedRenderable; at !== null; at = at.parent) {
      if (at === area.current) {
        renderer.currentFocusedRenderable?.blur();
        break;
      }
    }
    app.actions.popScreen();
    return true;
  };
  return (
    <box ref={area} width="100%" height="100%" alignItems="center" paddingTop={1}>
      <Palette
        title="Commands"
        placeholder="Type a command, a #ticket or a name"
        empty="Nothing matches"
        items={entries}
        itemKey={keyOf}
        rank={rank}
        renderItem={(entry) => (
          <>
            <Line grow>{labelOf(entry)}</Line>
            <Line width={sideWidth + 1} align="right" fg={colours.mutedText}>
              {sideOf(entry)}
            </Line>
          </>
        )}
        focused={isTop}
        active={active}
        onChoose={(entry) => {
          chosen.current =
            entry.kind === "command"
              ? () => entry.command.spec.run(latestContext.current)
              : () => openEntry(app, entry);
          if (!close()) chosen.current = undefined;
        }}
        onCancel={close}
      />
    </box>
  );
}
