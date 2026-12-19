import type { AppStore, PlainScreenKind } from "../state/app-state.ts";
import { confirm } from "./dialogs.tsx";
import { holdsUnsavedWork } from "./unsaved-work.ts";

/** The apps whose leave question is on screen: the header takes clicks meanwhile, and one is enough. */
const asking = new WeakSet<AppStore>();

/**
 * Runs `leave`, which closes every screen or those of `closing`, asking first while one of them
 * holds unsaved work.
 */
export function leaveScreens(
  app: AppStore,
  leave: () => void,
  closing?: ReadonlySet<number>,
): void {
  if (asking.has(app)) return;
  if (!holdsUnsavedWork(app, closing)) {
    leave();
    return;
  }
  asking.add(app);
  confirm(app, {
    title: "Leave the changes?",
    body: "Changes that are not saved will be lost.",
    confirmLabel: "Leave",
    cancelLabel: "Keep editing",
  })
    .finally(() => asking.delete(app))
    .then((yes) => {
      if (yes) leave();
    }, app.actions.showError);
}

/** Opens a page from a key or its tab; a page already at the bottom stays, and what it holds with it. */
export function leaveForPage(app: AppStore, kind: PlainScreenKind): void {
  const { screens } = app.getState();
  const closing = screens[0]?.kind === kind ? screens.slice(1) : screens;
  leaveScreens(app, () => app.actions.showPage(kind), new Set(closing.map((screen) => screen.id)));
}
