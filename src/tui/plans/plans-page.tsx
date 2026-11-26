import { useMemo } from "react";
import type { LaneChoice } from "../../core/plan/lanes.ts";
import type { PlanRecord } from "../../core/plan/record.ts";
import { useKeyHint } from "../commands/key-hint.ts";
import { BAR_WIDTH } from "../milestones/milestones-page.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { ProgressBar } from "../widgets/progress-bar.tsx";
import { type Column, Table } from "../widgets/table.tsx";
import { pageCursor } from "./commands.ts";

/** How a lane choice reads on the page and in the form. */
export const LANE_LABELS: Readonly<Record<LaneChoice, string>> = {
  none: "None",
  assignee: "Assignee",
};

const LANES_WIDTH = Math.max(lineWidth("Lanes"), ...Object.values(LANE_LABELS).map(lineWidth));

// The table is the page's one part that takes focus, so it holds it whenever the page is on top.
const KEEP_FOCUS = () => {};

function progressText(plan: PlanRecord): string {
  return `${plan.complete}/${plan.tickets}`;
}

/**
 * The project's plans by name, each with its lane choice, a bar of its complete tickets and the
 * count. The selected plan is the app state's, so it lasts through the form and another page.
 */
export function PlansPage() {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const create = useKeyHint("plans.new");
  const plans = state?.project?.plans;
  const cursor = state === undefined ? undefined : pageCursor(state)?.plan.id;

  const columns = useMemo((): readonly Column<PlanRecord>[] => {
    let widest = lineWidth("Done");
    for (const plan of plans ?? []) widest = Math.max(widest, lineWidth(progressText(plan)));
    return [
      { id: "name", title: "Plan", minWidth: 12, value: (plan) => plan.name },
      {
        id: "lanes",
        title: "Lanes",
        width: LANES_WIDTH,
        value: (plan) => LANE_LABELS[plan.lanes],
        tone: () => "mutedText",
      },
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

  if (app === undefined || plans === undefined) return null;
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <Table
        title="Plans"
        rows={plans}
        rowKey={(plan) => plan.id}
        columns={columns}
        cursor={cursor}
        onCursorChange={(key) => {
          const id = Number(key);
          app.actions.selectPlan(
            id,
            plans.findIndex((plan) => plan.id === id),
          );
        }}
        empty={create === undefined ? "No plans" : `No plans: ${create} makes one`}
        focused={isTop}
        onFocusRequest={KEEP_FOCUS}
        active={active}
      />
    </box>
  );
}
