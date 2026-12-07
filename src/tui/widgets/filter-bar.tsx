import type { BoxRenderable } from "@opentui/core";
import type { RefObject } from "react";
import { useColours } from "../theme.tsx";
import type { FocusProps } from "./controls.ts";
import { lineWidth } from "./cut.ts";
import { Line } from "./text.tsx";
import { TextField } from "./text-field.tsx";

const LABEL = "Filter";

export interface FilterBarProps extends FocusProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Says what the filter matches, with the key that focuses it. */
  readonly placeholder: string;
  /** What the filter shows of the list, as `filterCount()` says it. */
  readonly count: string;
  /** `enter` in the field. */
  readonly onSubmit: () => void;
  /** The box around the field, which the filter's own command layer targets. */
  readonly fieldBox: RefObject<BoxRenderable | null>;
}

/** The row over a page's list: the label, the filter's text field and the count. */
export function FilterBar(props: FilterBarProps) {
  const { count, fieldBox, ...field } = props;
  const colours = useColours();
  return (
    <box flexDirection="row" height={1} flexShrink={0} columnGap={1}>
      <Line width={lineWidth(LABEL)} fg={colours.mutedText}>
        {LABEL}
      </Line>
      <box ref={fieldBox} flexDirection="column" flexGrow={1} flexBasis={0}>
        <TextField {...field} />
      </box>
      <Line width={lineWidth(count)} fg={colours.mutedText}>
        {count}
      </Line>
    </box>
  );
}
