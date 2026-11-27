import { Footer } from "./commands/footer.tsx";
import { Header } from "./shell/header.tsx";
import { NoticeLine } from "./shell/notice-line.tsx";
import { ScreenStack } from "./shell/screen-stack.tsx";
import { APP_SCREENS, type ScreenSet } from "./shell/screens.tsx";
import { useColours } from "./theme.tsx";
import "./widgets/renderables.ts";

/**
 * The shell: the header with its rule across the whole width, then the page area with the screen
 * stack, the notice line and the footer, with a cell of gutter on each side. The terminal window is
 * the frame, so the shell draws none.
 */
export function RootFrame({ screens = APP_SCREENS }: { screens?: ScreenSet }) {
  const colours = useColours();
  return (
    <box backgroundColor={colours.background} flexGrow={1} flexDirection="column">
      <Header screens={screens} />
      <box flexGrow={1} flexDirection="column" paddingLeft={1} paddingRight={1}>
        <ScreenStack screens={screens} />
        <NoticeLine />
        <Footer />
      </box>
    </box>
  );
}
