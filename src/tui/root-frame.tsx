import { useColours } from "./theme.tsx";

export function RootFrame() {
  const colours = useColours();
  return (
    <box
      border
      title="hacopa"
      titleColor={colours.accent}
      borderColor={colours.border}
      backgroundColor={colours.background}
      flexGrow={1}
      paddingLeft={1}
    >
      <text fg={colours.text} content="press ctrl+c to quit" />
    </box>
  );
}
