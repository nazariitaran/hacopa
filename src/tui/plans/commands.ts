import type { PlanRecord } from "../../core/entities/plan.ts";
import {
  type FilterControl,
  filterCommandNames,
  filterCommands,
} from "../commands/filter-commands.ts";
import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import { confirm } from "../shell/dialogs.tsx";
import type { AppState, AppStore } from "../state/app-state.ts";
import { cursorRow } from "../state/milestones-page.ts";
import { filterPlans } from "../state/plans-page.ts";
import { type Controls, createControls } from "../widgets/controls.ts";
import { cut, oneLine } from "../widgets/cut.ts";
import { DIALOG_WIDTH } from "../widgets/dialog.tsx";

export const PLANS_LAYER = "page:plans" satisfies LayerId;
/** The layer of the plan form's page; it binds no key, so every letter types into its fields. */
export const PLAN_FORM_LAYER = "page:plan-form" satisfies LayerId;

/** The cells of a dialog's body line: the dialog less its border and padding. */
const BODY_WIDTH = DIALOG_WIDTH - 4;

/** Active while focus is in the Plans page's table, below the table's own row keys. */
export const PLANS_TABLE_LAYER = "field:plans-table" satisfies LayerId;
/** Active while focus is in the Plans page's filter field, over the field's own keys. */
export const PLANS_FILTER_LAYER = "field:plans-filter" satisfies LayerId;

export const PLANS_FILTERS: Controls<FilterControl> = createControls();

const NONE: readonly PlanRecord[] = [];

/** The plans the Plans page shows: those its filter keeps, by name. */
export function pageRows(state: AppState): readonly PlanRecord[] {
  return filterPlans(state.project?.plans ?? NONE, state.plansPage.query);
}

/** The plan under the Plans page's cursor and its row, as `state` holds them. */
export function pageCursor(
  state: AppState,
): { readonly plan: PlanRecord; readonly index: number } | undefined {
  const plans = pageRows(state);
  const index = cursorRow(plans, state.plansPage.selected, state.plansPage.index);
  const plan = plans[index];
  return plan === undefined ? undefined : { plan, index };
}

/** What the delete dialog says. */
export function deleteQuestion(plan: PlanRecord): string {
  const room = BODY_WIDTH - Bun.stringWidth("Delete ?");
  return `Delete ${cut(oneLine(plan.name), room)}?\n\nIts tickets stay as they are.`;
}

async function deleteWithConfirm(app: AppStore, plan: PlanRecord): Promise<void> {
  const sure = await confirm(app, {
    title: "Delete plan",
    body: deleteQuestion(plan),
    confirmLabel: "Delete",
  });
  if (sure) await app.actions.deletePlan(plan.id);
}

function withProject(context: CommandContext): AppStore | undefined {
  const app = context.app();
  return app === undefined || app.getState().project === null ? undefined : app;
}

/** A command on the plan under the page's cursor, which it hands to `act`. */
function onCursor(
  act: (app: AppStore, plan: PlanRecord, index: number) => void,
): Pick<CommandSpec, "available" | "run"> {
  const found = (context: CommandContext) => {
    const app = withProject(context);
    const cursor = app === undefined ? undefined : pageCursor(app.getState());
    return app === undefined || cursor === undefined ? undefined : { app, ...cursor };
  };
  return {
    available: (context) => found(context) !== undefined,
    run(context) {
      const cursor = found(context);
      if (cursor === undefined) return false;
      act(cursor.app, cursor.plan, cursor.index);
    },
  };
}

export const PLAN_COMMANDS: readonly CommandSpec[] = [
  ...filterCommands({
    names: filterCommandNames("plans", ["plan", "plans"]),
    listLayer: PLANS_TABLE_LAYER,
    filterLayer: PLANS_FILTER_LAYER,
    controls: PLANS_FILTERS,
  }),
  {
    id: "plans.open",
    title: "Open plan",
    layer: PLANS_LAYER,
    keys: ["return"],
    footer: { title: "Open", order: 1 },
    ...onCursor((app, plan, index) => {
      app.actions.selectPlan(plan.id, index);
      app.actions.pushPlan(plan.id);
    }),
  },
  {
    id: "plans.new",
    title: "New plan",
    layer: PLANS_LAYER,
    keys: ["n"],
    footer: { title: "New", order: 2 },
    available: (context) => withProject(context) !== undefined,
    run(context) {
      const app = withProject(context);
      if (app === undefined) return false;
      app.actions.pushPlanForm();
    },
  },
  {
    id: "plans.edit",
    title: "Edit plan",
    layer: PLANS_LAYER,
    keys: ["e"],
    footer: { title: "Edit", order: 3 },
    ...onCursor((app, plan, index) => {
      app.actions.selectPlan(plan.id, index);
      app.actions.pushPlanForm(plan.id);
    }),
  },
  {
    id: "plans.delete",
    title: "Delete plan",
    layer: PLANS_LAYER,
    // The delete key of a Mac keyboard sends backspace.
    keys: ["delete", "backspace"],
    footer: { title: "Delete", order: 4 },
    ...onCursor((app, plan) => {
      deleteWithConfirm(app, plan).catch(app.actions.showError);
    }),
  },
];
