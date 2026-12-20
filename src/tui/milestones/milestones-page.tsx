import type { BoxRenderable } from "@opentui/core";
import { useMemo, useRef, useState } from "react";
import type { MilestoneRecord } from "../../core/entities/milestone.ts";
import { filterControl } from "../commands/filter-commands.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { filterCount } from "../state/filter.ts";
import { useColours } from "../theme.tsx";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { FilterBar } from "../widgets/filter-bar.tsx";
import { ProgressBar } from "../widgets/progress-bar.tsx";
import { type Column, Table } from "../widgets/table.tsx";
import { Line } from "../widgets/text.tsx";
import {
  MILESTONES_FILTER_LAYER,
  MILESTONES_FILTERS,
  MILESTONES_TABLE_LAYER,
  pageCursor,
  pageRows,
} from "./commands.ts";

export const BAR_WIDTH = 20;
const DATE_WIDTH = lineWidth("YYYY-MM-DD");
const NO_MILESTONES: readonly MilestoneRecord[] = [];

type Part = "table" | "filter";

export function progressText(milestone: MilestoneRecord): string {
  return `${milestone.complete}/${milestone.tickets}`;
}

/** What a milestone with no ticket shows in place of its bar. */
export const NO_TICKETS = "No tickets";

/**
 * The project's milestones in order, each with its date, a bar of its complete tickets and the
 * count, under a text filter. The Date column shows only while a milestone has a date, so the names
 * get its room. The filter and the selected milestone are the app state's, so they last through
 * its screen and another page.
 */
export function MilestonesPage() {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const colours = useColours();
  const [part, setPart] = useState<Part>("table");
  const box = useRef<BoxRenderable | null>(null);
  const filterBox = useRef<BoxRenderable | null>(null);
  const tableBox = useRef<BoxRenderable | null>(null);
  const latest = useLatest({ part });
  const milestones = state?.project?.milestones;
  const rows = state === undefined ? NO_MILESTONES : pageRows(state);
  const cursor = state === undefined ? undefined : pageCursor(state)?.milestone.id;

  const control = useMemo(
    () =>
      filterControl({
        inFilter: () => latest.current.part === "filter",
        focus: (inFilter) => setPart(inFilter ? "filter" : "table"),
        query: () => app?.getState().milestonesPage.query ?? "",
        setQuery: (query) => app?.actions.queryMilestones(query),
        rows: () => (app === undefined ? 0 : pageRows(app.getState()).length),
        move(step) {
          if (app === undefined) return false;
          const now = app.getState();
          const shown = pageRows(now);
          const at = pageCursor(now)?.index;
          if (at === undefined) return false;
          const index = Math.max(0, Math.min(shown.length - 1, at + step));
          const next = shown[index];
          if (next !== undefined) app.actions.selectMilestone(next.id, index);
          return true;
        },
      }),
    [app, latest],
  );
  useControl(MILESTONES_FILTERS, box, control);
  useCommandLayer(MILESTONES_TABLE_LAYER, { target: tableBox, within: true, active });
  useCommandLayer(MILESTONES_FILTER_LAYER, { target: filterBox, within: true, active });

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

  if (app === undefined || state === undefined || milestones === undefined) return null;
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0}>
      <FilterBar
        fieldBox={filterBox}
        value={state.milestonesPage.query}
        onChange={(text) => app.actions.queryMilestones(text)}
        placeholder="/ name, date"
        count={filterCount(rows.length, milestones.length, ["milestone", "milestones"])}
        focused={isTop && part === "filter"}
        onFocusRequest={() => setPart("filter")}
        onSubmit={() => setPart("table")}
        active={active}
      />
      <box ref={tableBox} flexDirection="column" flexGrow={1} flexBasis={0}>
        <Table
          title="Milestones"
          columnTitles={false}
          rows={rows}
          rowKey={(milestone) => milestone.id}
          columns={columns}
          cursor={cursor}
          onCursorChange={(key) => {
            const id = Number(key);
            app.actions.selectMilestone(
              id,
              rows.findIndex((milestone) => milestone.id === id),
            );
          }}
          empty={milestones.length > 0 ? "No milestone matches the filter" : "No milestones"}
          focused={isTop && part === "table"}
          onFocusRequest={() => setPart("table")}
          active={active}
        />
      </box>
    </box>
  );
}
