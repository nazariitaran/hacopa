import { Footer } from "./commands/footer.tsx";
import { useAppState } from "./shell/app-slot.tsx";
import { Header } from "./shell/header.tsx";
import { NoticeLine } from "./shell/notice-line.tsx";
import { pushedScreen, screenName } from "./shell/screen-names.ts";
import { ScreenStack } from "./shell/screen-stack.tsx";
import { APP_SCREENS, type ScreenSet } from "./shell/screens.tsx";
import { useColours } from "./theme.tsx";
import { oneLine } from "./widgets/cut.ts";
import "./widgets/renderables.ts";

/**
 * The shell: the header, the page area with the screen stack, the notice line and the footer, with
 * a cell of gutter on each side. A screen pushed over a page puts its name in the border.
 */
export function RootFrame({ screens = APP_SCREENS }: { screens?: ScreenSet }) {
  const colours = useColours();
  const state = useAppState();
  const pushed = state === undefined ? undefined : pushedScreen(state, screens);
  const title =
    state === undefined || pushed === undefined
      ? "hacopa"
      : `hacopa · ${oneLine(screenName(pushed, state, screens))}`;
  return (
    <kit-box
      border
      fittedTitle={title}
      titleColor={colours.accent}
      borderColor={colours.border}
      backgroundColor={colours.background}
      flexGrow={1}
      paddingLeft={1}
      paddingRight={1}
      flexDirection="column"
    >
      <Header screens={screens} />
      <ScreenStack screens={screens} />
      <NoticeLine />
      <Footer />
    </kit-box>
  );
}
