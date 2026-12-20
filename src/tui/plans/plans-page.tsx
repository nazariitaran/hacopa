import type { BoxRenderable } from "@opentui/core";
import { useMemo, useRef, useState } from "react";
import type { PlanRecord } from "../../core/entities/plan.ts";
import type { LaneChoice } from "../../core/plan/lanes.ts";
import { filterControl } from "../commands/filter-commands.ts";
import { useKeyHint } from "../commands/key-hint.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { BAR_WIDTH } from "../milestones/milestones-page.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { filterCount } from "../state/filter.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { FilterBar } from "../widgets/filter-bar.tsx";
import { ProgressBar } from "../widgets/progress-bar.tsx";
import { type Column, Table } from "../widgets/table.tsx";
import {
  PLANS_FILTER_LAYER,
  PLANS_FILTERS,
  PLANS_TABLE_LAYER,
  pageCursor,
  pageRows,
} from "./commands.ts";

/** How a lane choice reads on the page and in the form. */
export const LANE_LABELS: Readonly<Record<LaneChoice, string>> = {
  none: "None",
  assignee: "Assignee",
};

type Part = "table" | "filter";

const NO_PLANS: readonly PlanRecord[] = [];

function progressText(plan: PlanRecord): string {
  return `${plan.complete}/${plan.tickets}`;
}

/**
 * The project's plans by name, each with a bar of its complete tickets and the count, under a text
 * filter. The filter and the selected plan are the app state's, so they last through the form and
 * another page.
 */
export function PlansPage() {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const create = useKeyHint("plans.new");
  const [part, setPart] = useState<Part>("table");
  const box = useRef<BoxRenderable | null>(null);
  const filterBox = useRef<BoxRenderable | null>(null);
  const tableBox = useRef<BoxRenderable | null>(null);
  const latest = useLatest({ part });
  const plans = state?.project?.plans;
  const rows = state === undefined ? NO_PLANS : pageRows(state);
  const cursor = state === undefined ? undefined : pageCursor(state)?.plan.id;

  const control = useMemo(
    () =>
      filterControl({
        inFilter: () => latest.current.part === "filter",
        focus: (inFilter) => setPart(inFilter ? "filter" : "table"),
        query: () => app?.getState().plansPage.query ?? "",
        setQuery: (query) => app?.actions.queryPlans(query),
        rows: () => (app === undefined ? 0 : pageRows(app.getState()).length),
        move(step) {
          if (app === undefined) return false;
          const now = app.getState();
          const shown = pageRows(now);
          const at = pageCursor(now)?.index;
          if (at === undefined) return false;
          const index = Math.max(0, Math.min(shown.length - 1, at + step));
          const next = shown[index];
          if (next !== undefined) app.actions.selectPlan(next.id, index);
          return true;
        },
      }),
    [app, latest],
  );
  useControl(PLANS_FILTERS, box, control);
  useCommandLayer(PLANS_TABLE_LAYER, { target: tableBox, within: true, active });
  useCommandLayer(PLANS_FILTER_LAYER, { target: filterBox, within: true, active });

  const columns = useMemo((): readonly Column<PlanRecord>[] => {
    let widest = lineWidth("Done");
    for (const plan of plans ?? []) widest = Math.max(widest, lineWidth(progressText(plan)));
    return [
      { id: "name", title: "Plan", minWidth: 12, value: (plan) => plan.name },
      {
        id: "progress",
        title: "Progress",
        width: BAR_WIDTH,
        value: () => "",
        cell: (plan) => <ProgressBar done={plan.complete} total={plan.tickets} width={BAR_WIDTH} />,
      },
      { id: "done", title: "Done", width: widest, align: "right", value: progressText },
    ];
  }, [plans]);

  if (app === undefined || state === undefined || plans === undefined) return null;
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0}>
      <FilterBar
        fieldBox={filterBox}
        value={state.plansPage.query}
        onChange={(text) => app.actions.queryPlans(text)}
        placeholder="/ name"
        count={filterCount(rows.length, plans.length, ["plan", "plans"])}
        focused={isTop && part === "filter"}
        onFocusRequest={() => setPart("filter")}
        onSubmit={() => setPart("table")}
        active={active}
      />
      <box ref={tableBox} flexDirection="column" flexGrow={1} flexBasis={0}>
        <Table
          title="Plans"
          columnTitles={false}
          rows={rows}
          rowKey={(plan) => plan.id}
          columns={columns}
          cursor={cursor}
          onCursorChange={(key) => {
            const id = Number(key);
            app.actions.selectPlan(
              id,
              rows.findIndex((plan) => plan.id === id),
            );
          }}
          empty={
            plans.length > 0
              ? "No plan matches the filter"
              : create === undefined
                ? "No plans"
                : `No plans: ${create} makes one`
          }
          focused={isTop && part === "table"}
          onFocusRequest={() => setPart("table")}
          active={active}
        />
      </box>
    </box>
  );
}
