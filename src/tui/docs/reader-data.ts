import { useMemo } from "react";
import type { AppStore, PageBody, PageSave, ProjectState } from "../state/app-state.ts";
import type { ReaderData } from "../widgets/markdown/runs.ts";
import { readerLinks } from "./reader-links.ts";

declare module "../widgets/markdown/runs.ts" {
  /** What a page's reader hands its block views and stops. */
  interface ReaderData {
    /** The app state, read when a stop acts, never from the layout's closure. */
    readonly app: AppStore;
    /** The project the page was laid out from: its handle, tickets, statuses, milestones and pages. */
    readonly project: ProjectState;
    readonly pageId: number;
    /** The body and etag the state holds now. */
    body(): PageBody | undefined;
    /**
     * Writes the page's body through the service, against the etag the state holds now; the state
     * takes the saved body, so the reader draws it. A conflict comes back as `refused`.
     */
    save(body: string | null): Promise<PageSave | undefined>;
  }
}

/**
 * The reader's data for a page: a new object only when the project in the state does, so a write
 * or a refresh lays the page out again and a scroll does not.
 */
export function usePageData(app: AppStore, project: ProjectState, pageId: number): ReaderData {
  return useMemo(() => {
    const body = () => app.getState().project?.bodies.get(pageId);
    return {
      app,
      project,
      pageId,
      body,
      save: (text: string | null) => app.actions.savePageBody(pageId, text, body()?.etag ?? ""),
      tick: (taskLine: number) => app.actions.tickTask(pageId, taskLine, body()?.etag ?? ""),
      openDiagram: (index: number) => {
        app.actions.pushDiagram(pageId, index);
      },
      ...readerLinks(app),
    };
  }, [app, project, pageId]);
}
