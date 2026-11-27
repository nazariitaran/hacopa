import { useColours, useIcons } from "../theme.tsx";
import { Line } from "./text.tsx";

/** One-cell mark drawn on items changed by the last manual refresh. */
export function ChangedMark() {
  const colours = useColours();
  const icons = useIcons();
  return (
    <Line width={1} fg={colours.warning}>
      {icons.changed}
    </Line>
  );
}
