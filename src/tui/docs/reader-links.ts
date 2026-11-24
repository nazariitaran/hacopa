import { sameName } from "../../core/names.ts";
import type { AppStore } from "../state/app-state.ts";

declare module "../widgets/markdown/runs.ts" {
  interface ReaderData {
    /**
     * Pushes the reader of the page of that name, found ignoring case among the state's pages as it
     * runs, over the screen on top; with no such page, the notice says so.
     */
    openPage(name: string): void;
    /** Pushes the ticket's detail while the state's project holds it; else the notice says so. */
    openTicket(id: number): void;
  }
}

/** What a reader's stops open pages and tickets with, from the app state as each runs. */
export function readerLinks(app: AppStore): {
  openPage(name: string): void;
  openTicket(id: number): void;
} {
  return {
    openPage(name) {
      const page = app.getState().project?.pages.find((each) => sameName(each.name, name));
      if (page === undefined) app.actions.showNotice(`no page "${name}"`, "error");
      else app.actions.pushDoc(page.id);
    },
    openTicket(id) {
      const held = app.getState().project?.tickets.some((ticket) => ticket.id === id) === true;
      if (held) app.actions.pushTicket(id);
      else app.actions.showNotice(`no ticket #${id}`, "error");
    },
  };
}
