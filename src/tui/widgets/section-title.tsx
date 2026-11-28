import { useColours } from "../theme.tsx";
import { lineWidth } from "./cut.ts";
import { Line } from "./text.tsx";

/** The heading of a part that has no border: its name, then a rule to the end of the row. */
export function SectionTitle(props: { readonly title: string; readonly focused?: boolean }) {
  const { title, focused = false } = props;
  const colours = useColours();
  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      <Line width={lineWidth(title) + 1} shrink bold fg={focused ? colours.focus : colours.accent}>
        {title}
      </Line>
      <box
        flexGrow={1}
        flexShrink={1}
        flexBasis={0}
        height={1}
        border={["top"]}
        borderStyle={focused ? "heavy" : "single"}
        borderColor={focused ? colours.focus : colours.border}
      />
    </box>
  );
}
