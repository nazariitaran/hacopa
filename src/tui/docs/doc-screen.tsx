import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { pageOf } from "../state/docs.ts";
import { PageView } from "./page-view.tsx";

// It holds focus whenever it is on top: the view is its only part.
const KEEP_FOCUS = () => {};

/**
 * The `doc` screen: one page on a page of its own, from the app state, so a refresh shows its new
 * body. A view whose page is gone is closed by the state.
 */
export function DocScreen() {
  const app = useAppStore();
  const state = useAppState();
  const { screen, isTop, active } = useScreen();
  const project = state?.project ?? null;
  const page =
    project === null || screen.pageId === undefined ? undefined : pageOf(project, screen.pageId);
  if (app === undefined || project === null || page === undefined) return null;
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <PageView
        key={page.id}
        app={app}
        project={project}
        page={page}
        initialThreadId={screen.threadId}
        changedThreadComments={state?.refreshChanges.threadComments}
        standalone
        onTop={isTop}
        focused={isTop}
        onFocusRequest={KEEP_FOCUS}
        active={active}
      />
    </box>
  );
}
