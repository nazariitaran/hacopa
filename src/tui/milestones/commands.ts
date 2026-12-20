import type { MilestoneRecord } from "../../core/entities/milestone.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import {
  type FilterControl,
  filterCommandNames,
  filterCommands,
} from "../commands/filter-commands.ts";
import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppState, AppStore } from "../state/app-state.ts";
import { cursorRow, filterMilestones, milestoneTickets } from "../state/milestones-page.ts";
import { type Controls, createControls } from "../widgets/controls.ts";
import { deleteWithConfirm, editMilestone, newMilestone } from "./milestone-actions.ts";

export const MILESTONES_LAYER = "page:milestones" satisfies LayerId;
export const MILESTONE_LAYER = "page:milestone" satisfies LayerId;
/** Active while focus is in the Milestones page's table, below the table's own row keys. */
export const MILESTONES_TABLE_LAYER = "field:milestones-table" satisfies LayerId;
/** Active while focus is in the Milestones page's filter field, over the field's own keys. */
export const MILESTONES_FILTER_LAYER = "field:milestones-filter" satisfies LayerId;

export const MILESTONES_FILTERS: Controls<FilterControl> = createControls();

const NONE: readonly MilestoneRecord[] = [];

/** The milestones the Milestones page shows: those its filter keeps, in order. */
export function pageRows(state: AppState): readonly MilestoneRecord[] {
  return filterMilestones(state.project?.milestones ?? NONE, state.milestonesPage.query);
}

/** The milestone under the Milestones page's cursor and its row, as `state` holds them. */
export function pageCursor(
  state: AppState,
): { readonly milestone: MilestoneRecord; readonly index: number } | undefined {
  const milestones = pageRows(state);
  const index = cursorRow(milestones, state.milestonesPage.selected, state.milestonesPage.index);
  const milestone = milestones[index];
  return milestone === undefined ? undefined : { milestone, index };
}

/** The milestone a `milestone` screen shows, and its tickets in rank order. */
export function screenMilestone(
  state: AppState,
  id: number | undefined,
): { readonly milestone: MilestoneRecord; readonly tickets: readonly TicketRecord[] } | undefined {
  const project = state.project;
  const milestone = project?.milestones.find((each) => each.id === id);
  if (project === null || milestone === undefined) return undefined;
  return { milestone, tickets: milestoneTickets(project.tickets, milestone.name) };
}

/** The ticket under the cursor of the milestone screen on top, and its row. */
export function screenCursor(
  state: AppState,
): { readonly ticket: TicketRecord; readonly index: number } | undefined {
  const top = state.screens.at(-1);
  if (top?.kind !== "milestone") return undefined;
  const shown = screenMilestone(state, top.milestoneId);
  if (shown === undefined) return undefined;
  const { ticket: selected, ticketIndex } = state.milestonesPage;
  const index = cursorRow(shown.tickets, selected, ticketIndex);
  const ticket = shown.tickets[index];
  return ticket === undefined ? undefined : { ticket, index };
}

function withProject(context: CommandContext): AppStore | undefined {
  const app = context.app();
  return app === undefined || app.getState().project === null ? undefined : app;
}

/** The milestone of the milestone screen on top, while the project holds it. */
function shownMilestoneId(context: CommandContext): number | undefined {
  const state = withProject(context)?.getState();
  const top = state?.screens.at(-1);
  if (state === undefined || top?.kind !== "milestone") return undefined;
  return screenMilestone(state, top.milestoneId)?.milestone.id;
}

/** The milestone of the milestone screen on top, when it has a description. */
function describedMilestoneId(context: CommandContext): number | undefined {
  const state = withProject(context)?.getState();
  const top = state?.screens.at(-1);
  if (state === undefined || top?.kind !== "milestone") return undefined;
  const milestone = screenMilestone(state, top.milestoneId)?.milestone;
  return milestone?.description == null ? undefined : milestone.id;
}

/** A command on the milestone under the page's cursor, which it hands to `act`. */
function onCursor(
  act: (app: AppStore, milestone: MilestoneRecord, index: number) => boolean | undefined,
  can: (state: AppState, index: number) => boolean = () => true,
): Pick<CommandSpec, "available" | "run"> {
  const found = (context: CommandContext) => {
    const app = withProject(context);
    const cursor = app === undefined ? undefined : pageCursor(app.getState());
    return app === undefined || cursor === undefined || !can(app.getState(), cursor.index)
      ? undefined
      : { app, ...cursor };
  };
  return {
    available: (context) => found(context) !== undefined,
    run(context) {
      const cursor = found(context);
      if (cursor === undefined) return false;
      return act(cursor.app, cursor.milestone, cursor.index);
    },
  };
}

function move(step: 1 | -1): Pick<CommandSpec, "available" | "run"> {
  return onCursor(
    (app, milestone) => {
      void app.actions.moveMilestoneBy(milestone.id, step);
      return undefined;
    },
    (state, index) => pageRows(state)[index + step] !== undefined,
  );
}

export const MILESTONE_COMMANDS: readonly CommandSpec[] = [
  ...filterCommands({
    names: filterCommandNames("milestones", ["milestone", "milestones"]),
    listLayer: MILESTONES_TABLE_LAYER,
    filterLayer: MILESTONES_FILTER_LAYER,
    controls: MILESTONES_FILTERS,
  }),
  {
    id: "milestones.open",
    title: "Open milestone",
    layer: MILESTONES_LAYER,
    keys: ["return"],
    footer: { title: "Open", order: 1 },
    ...onCursor((app, milestone, index) => {
      app.actions.selectMilestone(milestone.id, index);
      app.actions.pushMilestone(milestone.id);
      return undefined;
    }),
  },
  {
    id: "milestones.plan",
    title: "Plan of milestone",
    layer: MILESTONES_LAYER,
    keys: ["p"],
    footer: { title: "Plan" },
    ...onCursor((app, milestone, index) => {
      app.actions.selectMilestone(milestone.id, index);
      app.actions.pushMilestonePlan(milestone.id);
      return undefined;
    }),
  },
  {
    id: "milestones.new",
    title: "New milestone",
    layer: MILESTONES_LAYER,
    keys: ["n"],
    footer: { title: "New", order: 2 },
    available: (context) => withProject(context) !== undefined,
    run(context) {
      const app = withProject(context);
      if (app === undefined) return false;
      void newMilestone(app);
    },
  },
  {
    id: "milestones.edit",
    title: "Edit milestone",
    layer: MILESTONES_LAYER,
    keys: ["e"],
    footer: { title: "Edit", order: 3 },
    ...onCursor((app, milestone) => {
      void editMilestone(app, milestone);
      return undefined;
    }),
  },
  {
    id: "milestones.move-up",
    title: "Move milestone up",
    layer: MILESTONES_LAYER,
    keys: ["shift+up"],
    footer: { group: "reorder", title: "Reorder", order: 4 },
    ...move(-1),
  },
  {
    id: "milestones.move-down",
    title: "Move milestone down",
    layer: MILESTONES_LAYER,
    keys: ["shift+down"],
    footer: { group: "reorder", title: "Reorder", order: 4 },
    ...move(1),
  },
  {
    id: "milestones.delete",
    title: "Delete milestone",
    layer: MILESTONES_LAYER,
    // The delete key of a Mac keyboard sends backspace.
    keys: ["delete", "backspace"],
    footer: { title: "Delete", order: 5 },
    ...onCursor((app, milestone) => {
      void deleteWithConfirm(app, milestone);
      return undefined;
    }),
  },
  {
    id: "milestone.open-ticket",
    title: "Open ticket",
    layer: MILESTONE_LAYER,
    keys: ["return"],
    footer: { title: "Open", order: 1 },
    available(context) {
      const app = withProject(context);
      return app !== undefined && screenCursor(app.getState()) !== undefined;
    },
    run(context) {
      const app = withProject(context);
      const cursor = app === undefined ? undefined : screenCursor(app.getState());
      if (app === undefined || cursor === undefined) return false;
      app.actions.selectMilestoneTicket(cursor.ticket.id, cursor.index);
      app.actions.pushTicket(cursor.ticket.id);
    },
  },
  {
    id: "milestone.plan",
    title: "Plan of milestone",
    layer: MILESTONE_LAYER,
    keys: ["p"],
    footer: { title: "Plan", order: 2 },
    available: (context) => shownMilestoneId(context) !== undefined,
    run(context) {
      const app = context.app();
      const id = shownMilestoneId(context);
      if (app === undefined || id === undefined) return false;
      app.actions.pushMilestonePlan(id);
    },
  },
  {
    id: "milestone.description",
    title: "Description",
    layer: MILESTONE_LAYER,
    keys: ["d"],
    footer: { title: "Description", order: 3 },
    available: (context) => describedMilestoneId(context) !== undefined,
    run(context) {
      const app = context.app();
      const id = describedMilestoneId(context);
      if (app === undefined || id === undefined) return false;
      app.actions.pushDescription({ milestoneId: id });
    },
  },
];
