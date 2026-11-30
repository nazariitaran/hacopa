import type { Direction } from "../../core/plan/geometry.ts";
import type { PlanGraph } from "../../core/plan/layout.ts";
import type { PlanRecord } from "../../core/plan/record.ts";
import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type LayerId,
} from "../commands/registry.ts";
import { confirm } from "../shell/dialogs.tsx";
import type { AppStore, DescriptionOf, Screen } from "../state/app-state.ts";
import {
  cardAfter,
  clearTrace,
  fitted,
  LAST_INCLUDE_NOTICE,
  milestonePlan,
  moveCard,
  type PlanViewState,
  panned,
  panStep,
  planGraphOf,
  removesLastInclude,
  selectCard,
  shownCard,
  zoomed,
} from "../state/plan-view.ts";
import { cut, oneLine } from "../widgets/cut.ts";
import { DIALOG_WIDTH } from "../widgets/dialog.tsx";

export const PLAN_LAYER = "page:plan" satisfies LayerId;
export const DESCRIPTION_LAYER = "overlay:description" satisfies LayerId;

/** The cells of a dialog's body line: the dialog less its border and padding. */
const BODY_WIDTH = DIALOG_WIDTH - 4;

/** The plan screen on top, with its plan, its layout and what it shows, as the state holds them now. */
export interface ShownPlan {
  readonly app: AppStore;
  readonly screen: Screen;
  readonly name: string;
  /** The stored plan; undefined for a milestone's plan, which nothing stores. */
  readonly plan: PlanRecord | undefined;
  readonly graph: PlanGraph;
  readonly view: PlanViewState;
}

/** The plan screen on top, or the screen given, as the state holds it now. */
export function shownPlan(app: AppStore | undefined, screen?: Screen): ShownPlan | undefined {
  if (app === undefined) return undefined;
  const state = app.getState();
  const shown = screen ?? state.screens.at(-1);
  const project = state.project;
  if (shown?.kind !== "plan" || shown.planView === undefined || project === null) return undefined;
  const view = shown.planView;
  if (shown.planId === undefined) {
    const milestone = project.milestones.find((each) => each.id === shown.milestoneId);
    if (milestone === undefined) return undefined;
    const graph = planGraphOf(project.tickets, milestonePlan(milestone));
    return { app, screen: shown, name: milestone.name, plan: undefined, graph, view };
  }
  const plan = project.plans.find((each) => each.id === shown.planId);
  if (plan === undefined) return undefined;
  const graph = planGraphOf(project.tickets, plan);
  return { app, screen: shown, name: plan.name, plan, graph, view };
}

/** The plan on top when it is a stored one. */
function storedShown(
  app: AppStore | undefined,
): (ShownPlan & { readonly plan: PlanRecord }) | undefined {
  const shown = shownPlan(app);
  return shown?.plan === undefined ? undefined : { ...shown, plan: shown.plan };
}

/** Whose description the plan on top shows with `d`: its own, or its milestone's; none when empty. */
function describedShown(context: CommandContext): { app: AppStore; of: DescriptionOf } | undefined {
  const shown = shownPlan(context.app());
  if (shown === undefined) return undefined;
  if (shown.plan !== undefined) {
    return shown.plan.description === null
      ? undefined
      : { app: shown.app, of: { planId: shown.plan.id } };
  }
  const milestoneId = shown.screen.milestoneId;
  const milestone = shown.app
    .getState()
    .project?.milestones.find((each) => each.id === milestoneId);
  return milestone?.description == null
    ? undefined
    : { app: shown.app, of: { milestoneId: milestone.id } };
}

/** The plan screen of that id as the state holds it now, wherever it stands on the stack. */
export function planScreenNow(app: AppStore, screenId: number): ShownPlan | undefined {
  const screen = app.getState().screens.find((each) => each.id === screenId);
  return screen === undefined ? undefined : shownPlan(app, screen);
}

/** The plan on top, when it has at least one card. */
function withNodes(context: CommandContext): ShownPlan | undefined {
  const shown = shownPlan(context.app());
  return shown === undefined || shown.graph.layout.nodes.length === 0 ? undefined : shown;
}

/** The selected card of the plan on top, when it has one. */
function withCard(context: CommandContext): (ShownPlan & { readonly card: number }) | undefined {
  const shown = shownPlan(context.app());
  const card = shown === undefined ? null : shownCard(shown.graph, shown.view);
  return shown === undefined || card === null ? undefined : { ...shown, card };
}

/** The selected card of the plan on top, when the plan is a stored one and holds the card itself. */
function withOwnCard(
  context: CommandContext,
): (ShownPlan & { readonly plan: PlanRecord; readonly card: number }) | undefined {
  const shown = withCard(context);
  // An outside card is drawn for a dependency; the plan's filters do not hold it.
  if (shown?.plan === undefined || shown.graph.nodes.get(shown.card)?.outside !== false) {
    return undefined;
  }
  return { ...shown, plan: shown.plan };
}

/** A command that changes what the plan on top shows; a change to nothing passes the key on. */
function viewChange(
  change: (graph: PlanGraph, view: PlanViewState) => PlanViewState | null,
  can: (shown: ShownPlan) => boolean = () => true,
): Pick<CommandSpec, "available" | "run"> {
  const found = (context: CommandContext) => {
    const shown = withNodes(context);
    return shown === undefined || !can(shown) ? undefined : shown;
  };
  return {
    available: (context) => found(context) !== undefined,
    run(context) {
      const shown = found(context);
      const next = shown === undefined ? null : change(shown.graph, shown.view);
      if (shown === undefined || next === null) return false;
      shown.app.actions.setPlanView(shown.screen.id, next);
    },
  };
}

function removeQuestion(plan: PlanRecord, card: number, title: string): string {
  const name = cut(oneLine(plan.name), BODY_WIDTH - Bun.stringWidth("From plan :"));
  const ticket = cut(`#${card} ${oneLine(title)}`, BODY_WIDTH - Bun.stringWidth("Remove ?"));
  return `Remove ${ticket}?\n\nFrom plan ${name}: the ticket stays as it is.`;
}

async function removeWithConfirm(
  shown: ShownPlan & { readonly plan: PlanRecord; readonly card: number },
): Promise<void> {
  const { app, plan, graph, card, screen } = shown;
  if (removesLastInclude(plan, card)) {
    app.actions.showNotice(LAST_INCLUDE_NOTICE, "error");
    return;
  }
  const title = graph.tickets.get(card)?.title ?? "";
  const sure = await confirm(app, {
    title: "Remove from plan",
    body: removeQuestion(plan, card, title),
    confirmLabel: "Remove",
  });
  if (!sure) return;
  const next = cardAfter(graph, card);
  if ((await app.actions.removeFromPlan(plan, card)) === undefined) return;
  const after = planScreenNow(app, screen.id);
  if (after === undefined || after.graph.nodes.has(card) || next === null) return;
  app.actions.setPlanView(screen.id, selectCard(after.graph, after.view, next));
}

const MOVES: readonly { direction: Direction; title: string }[] = [
  { direction: "left", title: "Left" },
  { direction: "right", title: "Right" },
  { direction: "up", title: "Up" },
  { direction: "down", title: "Down" },
];

export const PLAN_VIEW_COMMANDS: readonly CommandSpec[] = [
  ...MOVES.map(
    ({ direction, title }): CommandSpec => ({
      id: `plan.card-${direction}`,
      title: `Card ${title.toLowerCase()}`,
      layer: PLAN_LAYER,
      keys: [direction],
      footer: FOOTER_MOVE,
      ...viewChange((graph, view) => moveCard(graph, view, direction)),
    }),
  ),
  ...MOVES.map(
    ({ direction, title }): CommandSpec => ({
      id: `plan.pan-${direction}`,
      title: `Pan ${title.toLowerCase()}`,
      layer: PLAN_LAYER,
      keys: [`shift+${direction}`],
      footer: { place: "view", group: "pan", title: "Pan", order: 1 },
      ...viewChange((graph, view) => {
        const { dx, dy } = panStep(view.size, direction);
        return panned(graph, view, dx, dy);
      }),
    }),
  ),
  {
    id: "plan.open-ticket",
    title: "Open ticket",
    layer: PLAN_LAYER,
    keys: ["return"],
    footer: { title: "Open", order: 1 },
    available: (context) => withCard(context) !== undefined,
    run(context) {
      const shown = withCard(context);
      if (shown === undefined) return false;
      shown.app.actions.pushTicket(shown.card);
    },
  },
  {
    id: "plan.take-out",
    title: "Remove ticket from plan",
    layer: PLAN_LAYER,
    keys: ["x"],
    footer: { title: "Remove", order: 2 },
    available: (context) => withOwnCard(context) !== undefined,
    run(context) {
      const shown = withOwnCard(context);
      if (shown === undefined) return false;
      removeWithConfirm(shown).catch(shown.app.actions.showError);
    },
  },
  {
    id: "plan.edit",
    title: "Edit plan",
    layer: PLAN_LAYER,
    keys: ["e"],
    footer: { title: "Edit", order: 3 },
    available: (context) => storedShown(context.app()) !== undefined,
    run(context) {
      const shown = storedShown(context.app());
      if (shown === undefined) return false;
      shown.app.actions.pushPlanForm(shown.plan.id);
    },
  },
  {
    id: "plan.description",
    title: "Description",
    layer: PLAN_LAYER,
    keys: ["d"],
    footer: { title: "Description", order: 3 },
    available: (context) => describedShown(context) !== undefined,
    run(context) {
      const described = describedShown(context);
      if (described === undefined) return false;
      described.app.actions.pushDescription(described.of);
    },
  },
  {
    id: "plan.close-description",
    title: "Hide description",
    layer: DESCRIPTION_LAYER,
    keys: ["d"],
    footer: { title: "Description", order: 3 },
    run(context) {
      const app = context.app();
      if (app?.getState().screens.at(-1)?.kind !== "description") return false;
      app.actions.popScreen();
    },
  },
  {
    id: "plan.zoom-in",
    title: "Larger cards",
    layer: PLAN_LAYER,
    keys: ["+", "="],
    footer: { place: "view", group: "zoom", title: "Zoom", order: 2 },
    ...viewChange((graph, view) => zoomed(graph, view, 1)),
  },
  {
    id: "plan.zoom-out",
    title: "Smaller cards",
    layer: PLAN_LAYER,
    keys: ["-"],
    footer: { place: "view", group: "zoom", title: "Zoom", order: 2 },
    ...viewChange((graph, view) => zoomed(graph, view, -1)),
  },
  {
    id: "plan.zoom-fit",
    title: "Cards that fit",
    layer: PLAN_LAYER,
    keys: ["0"],
    footer: { place: "view", group: "zoom", title: "Zoom", order: 2 },
    ...viewChange(fitted),
  },
  {
    id: "plan.clear-trace",
    title: "Clear trace",
    layer: PLAN_LAYER,
    keys: ["escape"],
    footer: { title: "Clear trace", order: 4 },
    ...viewChange(
      (_, view) => clearTrace(view),
      (shown) => shown.view.traced || shownCard(shown.graph, shown.view) !== null,
    ),
  },
];
