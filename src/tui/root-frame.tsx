import { Footer } from "./commands/footer.tsx";
import { Header } from "./shell/header.tsx";
import { NoticeLine } from "./shell/notice-line.tsx";
import { ScreenStack } from "./shell/screen-stack.tsx";
import { APP_SCREENS, type ScreenSet } from "./shell/screens.tsx";
import { useColours } from "./theme.tsx";

/** The shell: the header, the page area with the screen stack, the notice line and the footer. */
export function RootFrame({ screens = APP_SCREENS }: { screens?: ScreenSet }) {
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
      <Header screens={screens} />
      <ScreenStack screens={screens} />
      <NoticeLine />
      <Footer />
    </box>
  );
}
