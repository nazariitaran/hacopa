import { useMemo, useRef, useState } from "react";
import type { MilestoneRecord } from "../../core/milestone.ts";
import { useAppState } from "../shell/app-slot.tsx";
import { askWith, type DialogPlace } from "../shell/dialogs.tsx";
import type { AppStore } from "../state/app-state.ts";
import { useColours, useIcons } from "../theme.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { Palette } from "../widgets/palette.tsx";
import { Line } from "../widgets/text.tsx";

/** Cells, borders included. */
const PICKER_WIDTH = 64;

const NO_MILESTONES: readonly MilestoneRecord[] = [];

export interface MilestonePickerSpec {
  /** The picker's title before the picked count. */
  readonly title: string;
  /** The milestone ids picked when it opens. */
  readonly picked: readonly number[];
  /** Milestones that cannot be picked, with the reason shown on the row. */
  readonly unavailable?: ReadonlyMap<number, string>;
}

/**
 * Opens the milestone multiselect over the screen on top: the ids picked when it is confirmed,
 * sorted, or undefined when it is cancelled.
 */
export function pickMilestones(
  app: AppStore,
  spec: MilestonePickerSpec,
): Promise<number[] | undefined> {
  return askWith<number[]>(app, (place) => <MilestonePicker {...spec} {...place} />);
}

const milestoneKey = (milestone: MilestoneRecord) => milestone.id;
const milestoneTexts = (milestone: MilestoneRecord) => [milestone.name];

/**
 * The state's milestones, the ones picked as it opens first, filtered by name. `tab` or a click
 * toggles a milestone, `enter` confirms the picked set (with none ticked and none toggled, the
 * milestone under the cursor), and `escape` cancels. A milestone in `unavailable` is muted with its
 * reason and cannot be picked; one picked already can be dropped.
 */
function MilestonePicker(props: MilestonePickerSpec & DialogPlace<number[]>) {
  const { title, unavailable, focused, active, answer } = props;
  const colours = useColours();
  const icons = useIcons();
  const items = useAppState()?.project?.milestones ?? NO_MILESTONES;
  const known = useMemo(() => new Set(items.map((milestone) => milestone.id)), [items]);
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set(props.picked));
  // Two toggles between frames must both see the first.
  const pickedNow = useRef(picked);
  // Once anything was toggled, `enter` keeps what is ticked, even nothing, so a list can be emptied.
  const toggled = useRef(false);

  const toggle = (milestone: MilestoneRecord): boolean => {
    const was = pickedNow.current;
    if (!was.has(milestone.id) && unavailable?.has(milestone.id) === true) return false;
    const next = new Set(was);
    if (next.has(milestone.id)) next.delete(milestone.id);
    else next.add(milestone.id);
    pickedNow.current = next;
    toggled.current = true;
    setPicked(next);
    return true;
  };

  const confirm = (under: MilestoneRecord | undefined) => {
    // A field that held only ids deleted since is emptied by enter, not given the cursor's row.
    if (pickedNow.current.size === 0 && !toggled.current && under !== undefined && !toggle(under)) {
      return;
    }
    answer([...pickedNow.current].filter((id) => known.has(id)).sort((a, b) => a - b));
  };

  return (
    <box width="100%" height="100%" alignItems="center" paddingTop={1}>
      <Palette<MilestoneRecord>
        title={`${title} (${[...picked].filter((id) => known.has(id)).length} picked)`}
        placeholder="Filter milestones"
        empty={items.length === 0 ? "No milestones" : "No milestone matches"}
        items={items}
        itemKey={milestoneKey}
        leading={props.picked}
        texts={milestoneTexts}
        width={PICKER_WIDTH}
        renderItem={(milestone) => {
          const reason = unavailable?.get(milestone.id);
          const muted = reason === undefined ? undefined : colours.mutedText;
          const end = reason ?? milestone.date ?? "";
          return (
            <>
              <Line width={2} fg={muted ?? colours.accent}>
                {picked.has(milestone.id) ? icons.checkboxOn : icons.checkboxOff}
              </Line>
              <Line grow fg={muted ?? colours.text}>
                {milestone.name}
              </Line>
              {end === "" ? null : (
                <Line width={lineWidth(end) + 1} shrink align="right" fg={colours.mutedText}>
                  {end}
                </Line>
              )}
            </>
          );
        }}
        onToggle={toggle}
        onConfirm={confirm}
        onCancel={() => answer(undefined)}
        focused={focused}
        active={active}
      />
    </box>
  );
}
