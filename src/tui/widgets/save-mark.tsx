import { useAnimationTick } from "@opentui/react";
import { useRef, useState } from "react";
import { useColours, useIcons } from "../theme.tsx";
import { lineWidth } from "./cut.ts";
import { Line } from "./text.tsx";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const FPS = 12;
/** A save takes a few milliseconds; the spinner stays this long so it is seen at all. */
export const LEAST_SPIN_MS = 400;
export const SAVED = "Saved";

/**
 * Beside a value that saves on its own: a spinner while `saving`, for at least `LEAST_SPIN_MS` on
 * the renderer's clock, then a check and `Saved`. It ticks only while it spins. Without `saving` it
 * is blank, keeping the mark's room. A new save is a new mark: give it a new `key`.
 */
export function SaveMark({ saving }: { readonly saving?: boolean }) {
  const colours = useColours();
  const icons = useIcons();
  const [spinning, setSpinning] = useState(saving === true);
  const [frame, setFrame] = useState(0);
  const started = useRef<number | undefined>(undefined);
  useAnimationTick(spinning ? FPS : undefined, (_delta, _ticks, time) => {
    started.current ??= time;
    if (!saving && time - started.current >= LEAST_SPIN_MS) setSpinning(false);
    else setFrame((was) => (was + 1) % FRAMES.length);
  });
  const text =
    saving === undefined ? "" : spinning ? (FRAMES[frame] ?? "") : `${icons.check} ${SAVED}`;
  return (
    <Line
      width={lineWidth(`${icons.check} ${SAVED}`)}
      fg={spinning ? colours.mutedText : colours.success}
    >
      {text}
    </Line>
  );
}
