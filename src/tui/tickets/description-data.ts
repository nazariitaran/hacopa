import { useMemo } from "react";
import { readerLinks } from "../docs/reader-links.ts";
import type { AppStore, ProjectState } from "../state/app-state.ts";
import type { ReaderData } from "../widgets/markdown/runs.ts";

/**
 * The reader's data for a ticket's description: what draws its links and opens them, and nothing
 * that writes, since a description is read-only in the detail. A new object only when the project
 * in the state is, so a refresh lays the description out again and a scroll does not.
 */
export function useDescriptionData(app: AppStore, project: ProjectState): Partial<ReaderData> {
  return useMemo(() => ({ app, project, ...readerLinks(app) }), [app, project]);
}
