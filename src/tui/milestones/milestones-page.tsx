import { useMemo } from "react";
import type { MilestoneRecord } from "../../core/milestone.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { ProgressBar } from "../widgets/progress-bar.tsx";
import { type Column, Table } from "../widgets/table.tsx";
import { pageCursor } from "./commands.ts";

export const BAR_WIDTH = 20;
const DATE_WIDTH = lineWidth("YYYY-MM-DD");

// The table is the page's one part that takes focus, so it holds it whenever the page is on top.
const KEEP_FOCUS = () => {};

export function progressText(milestone: MilestoneRecord): string {
  return `${milestone.complete}/${milestone.tickets}`;
}

/**
 * The project's milestones in order, each with its date, a bar of its complete tickets and the
 * count. The selected milestone is the app state's, so it lasts through its screen and another page.
 */
export function MilestonesPage() {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const milestones = state?.project?.milestones;
  const cursor = state === undefined ? undefined : pageCursor(state)?.milestone.id;

  const columns = useMemo((): readonly Column<MilestoneRecord>[] => {
    let widest = lineWidth("Done");
    for (const milestone of milestones ?? []) {
      widest = Math.max(widest, lineWidth(progressText(milestone)));
    }
    return [
      { id: "name", title: "Milestone", minWidth: 12, value: (milestone) => milestone.name },
      {
        id: "date",
        title: "Date",
        width: DATE_WIDTH,
        value: (milestone) => milestone.date ?? "",
        tone: () => "mutedText",
      },
      {
        id: "progress",
        title: "Progress",
        width: BAR_WIDTH,
        value: () => "",
        cell: (milestone) => (
          <ProgressBar done={milestone.complete} total={milestone.tickets} width={BAR_WIDTH} />
        ),
      },
      {
        id: "done",
        title: "Done",
        width: widest,
        align: "right",
        value: progressText,
      },
    ];
  }, [milestones]);

  if (app === undefined || milestones === undefined) return null;
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <Table
        title="Milestones"
        rows={milestones}
        rowKey={(milestone) => milestone.id}
        columns={columns}
        cursor={cursor}
        onCursorChange={(key) => {
          const id = Number(key);
          app.actions.selectMilestone(
            id,
            milestones.findIndex((milestone) => milestone.id === id),
          );
        }}
        empty="No milestones"
        focused={isTop}
        onFocusRequest={KEEP_FOCUS}
        active={active}
      />
    </box>
  );
}
