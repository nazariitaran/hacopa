import { useColours } from "../theme.tsx";
import { filledCells, PROGRESS_DONE_CELL, PROGRESS_LEFT_CELL } from "./progress.ts";
import { Line } from "./text.tsx";

/** One line, `width` cells: the done part in `success`, the rest of the track in `border`. */
export function ProgressBar(props: {
  readonly done: number;
  readonly total: number;
  readonly width: number;
}) {
  const { done, total, width } = props;
  const colours = useColours();
  const filled = filledCells(done, total, width);
  const left = Math.max(0, width - filled);
  return (
    <box flexDirection="row" width={width} height={1} flexShrink={0}>
      {filled > 0 ? (
        <Line key="done" width={filled} fg={colours.success}>
          {PROGRESS_DONE_CELL.repeat(filled)}
        </Line>
      ) : null}
      {left > 0 ? (
        <Line key="left" width={left} fg={colours.border}>
          {PROGRESS_LEFT_CELL.repeat(left)}
        </Line>
      ) : null}
    </box>
  );
}
