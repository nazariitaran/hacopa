import { useLayoutEffect } from "react";
import { useAvailabilityReport } from "../commands/availability.ts";
import { useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppStore } from "../state/app-state.ts";
import { useLatest } from "../widgets/controls.ts";

/** The id of the ticket under a view's cursor, or null when there is none. */
export type ShownTicket = () => number | null;

// One report per Tickets page, by app and screen id: only the view knows its order, filter and
// which of its parts holds the cursor.
const reports = new WeakMap<AppStore, Map<number, ShownTicket>>();

/**
 * Tells the page which ticket the view on show has under its cursor. Each view calls it once; the
 * commands that act on "the ticket under the cursor" read it through `shownTicket()`.
 */
export function useShownTicket(report: ShownTicket): void {
  const app = useAppStore();
  const { screen } = useScreen();
  const latest = useLatest(report);
  useLayoutEffect(() => {
    if (app === undefined) return undefined;
    let byScreen = reports.get(app);
    if (byScreen === undefined) {
      byScreen = new Map();
      reports.set(app, byScreen);
    }
    const shown: ShownTicket = () => latest.current();
    byScreen.set(screen.id, shown);
    return () => {
      if (byScreen.get(screen.id) === shown) byScreen.delete(screen.id);
    };
  }, [app, screen.id, latest]); // The commands' checks read the report, which changes after the footer has drawn.
  useAvailabilityReport(report());
}

/** The ticket under the cursor of the view on show of the top Tickets page, if any. */
export function shownTicket(app: AppStore): number | undefined {
  const page = app.getState().screens.findLast((screen) => screen.kind === "tickets");
  if (page === undefined) return undefined;
  return reports.get(app)?.get(page.id)?.() ?? undefined;
}
