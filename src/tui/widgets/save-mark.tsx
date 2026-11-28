import { useAnimationTick } from "@opentui/react";
import { useRef, useState } from "react";
import { useColours, useIcons } from "../theme.tsx";
import { lineWidth } from "./cut.ts";
import { Line } from "./text.tsx";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const FPS = 12;
/** Brief bold pulse when `Saved` appears, so repeated saves on one field read clearly without delay. */
export const FLASH_MS = 160;
export const SAVED = "Saved";

/**
 * Beside a value that saves on its own: a spinner while `saving` is true, then `✓ Saved` at once
 * (briefly bold for `FLASH_MS` on the renderer's clock, then settling to regular `success` and
 * stopping). Without `saving` it is blank, keeping the mark's room. A new save is a new mark: give
 * it a new `key`.
 */
export function SaveMark({ saving }: { readonly saving?: boolean }) {
  const colours = useColours();
  const icons = useIcons();
  const [frame, setFrame] = useState(0);
  const [flashing, setFlashing] = useState(saving === false);
  const prevSaving = useRef(saving);
  const flashStarted = useRef<number | undefined>(undefined);

  if (saving !== prevSaving.current) {
    prevSaving.current = saving;
    if (saving === false) {
      flashStarted.current = undefined;
      if (!flashing) setFlashing(true);
    } else if (flashing) {
      setFlashing(false);
    }
  }

  const active = saving === true || (saving === false && flashing);
  useAnimationTick(active ? FPS : undefined, (_delta, _ticks, time) => {
    if (saving === true) {
      setFrame((was) => (was + 1) % FRAMES.length);
    } else if (flashing) {
      flashStarted.current ??= time;
      if (time - flashStarted.current >= FLASH_MS) setFlashing(false);
    }
  });

  const text =
    saving === undefined ? "" : saving ? (FRAMES[frame] ?? "") : `${icons.check} ${SAVED}`;
  return (
    <Line
      width={lineWidth(`${icons.check} ${SAVED}`)}
      fg={saving ? colours.mutedText : colours.success}
      bold={saving === false && flashing}
    >
      {text}
    </Line>
  );
}
