import { Footer } from "./commands/footer.tsx";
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
      flexDirection="column"
    >
      <box flexGrow={1} flexBasis={0} />
      <Footer />
    </box>
  );
}
