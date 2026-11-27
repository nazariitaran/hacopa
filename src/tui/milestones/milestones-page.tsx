import { useMemo } from "react";
import type { MilestoneRecord } from "../../core/milestone.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useColours } from "../theme.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { ProgressBar } from "../widgets/progress-bar.tsx";
import { type Column, Table } from "../widgets/table.tsx";
import { Line } from "../widgets/text.tsx";
import { pageCursor } from "./commands.ts";

export const BAR_WIDTH = 20;
const DATE_WIDTH = lineWidth("YYYY-MM-DD");

// The table is the page's one part that takes focus, so it holds it whenever the page is on top.
const KEEP_FOCUS = () => {};

export function progressText(milestone: MilestoneRecord): string {
  return `${milestone.complete}/${milestone.tickets}`;
}

/** What a milestone with no ticket shows in place of its bar. */
export const NO_TICKETS = "No tickets";

/**
 * The project's milestones in order, each with its date, a bar of its complete tickets and the
 * count. The Date column shows only while a milestone has a date, so the names get its room. The
 * selected milestone is the app state's, so it lasts through its screen and another page.
 */
export function MilestonesPage() {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const colours = useColours();
  const milestones = state?.project?.milestones;
  const cursor = state === undefined ? undefined : pageCursor(state)?.milestone.id;

  const columns = useMemo((): readonly Column<MilestoneRecord>[] => {
    let widest = lineWidth("Done");
    for (const milestone of milestones ?? []) {
      widest = Math.max(widest, lineWidth(progressText(milestone)));
    }
    const dated = (milestones ?? []).some((milestone) => milestone.date !== null);
    return [
      { id: "name", title: "Milestone", minWidth: 12, value: (milestone) => milestone.name },
      ...(dated
        ? [
            {
              id: "date",
              title: "Date",
              width: DATE_WIDTH,
              value: (milestone: MilestoneRecord) => milestone.date ?? "",
              tone: () => "mutedText" as const,
            },
          ]
        : []),
      {
        id: "progress",
        title: "Progress",
        width: BAR_WIDTH,
        value: (milestone) => (milestone.tickets === 0 ? NO_TICKETS : ""),
        cell: (milestone) =>
          milestone.tickets === 0 ? (
            <Line grow fg={colours.mutedText}>
              {NO_TICKETS}
            </Line>
          ) : (
            <ProgressBar done={milestone.complete} total={milestone.tickets} width={BAR_WIDTH} />
          ),
      },
      {
        id: "done",
        title: "Done",
        width: widest,
        align: "right",
        value: (milestone) => (milestone.tickets === 0 ? "" : progressText(milestone)),
      },
    ];
  }, [milestones, colours]);

  if (app === undefined || milestones === undefined) return null;
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <Table
        title="Milestones"
        columnTitles={false}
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
