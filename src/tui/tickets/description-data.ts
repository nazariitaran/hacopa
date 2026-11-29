import { useCallback, useMemo } from "react";
import { type PageCheckProblem, pageCheckProject } from "../../core/markdown/page-check.ts";
import type { ParsedPage } from "../../core/markdown/segments.ts";
import { readerLinks } from "../docs/reader-links.ts";
import type { AppStore, ProjectState } from "../state/app-state.ts";
import { problemsOf } from "../state/doc-editor.ts";
import type { ReaderData } from "../widgets/markdown/runs.ts";

/**
 * The reader's data for a description (a ticket's, a milestone's or a plan's): what draws its links
 * and opens them, and nothing that writes, since a description is read-only where it is drawn. A
 * new object only when the project in the state is, so a refresh lays the description out again
 * and a scroll does not.
 */
export function useDescriptionData(app: AppStore, project: ProjectState): Partial<ReaderData> {
  return useMemo(() => ({ app, project, ...readerLinks(app) }), [app, project]);
}

/** The problems a description's reader lists, checked as a page is against the project. */
export function useDescriptionProblems(
  project: ProjectState,
): (page: ParsedPage) => readonly PageCheckProblem[] {
  const { statuses, milestones, plans, pages, tickets } = project;
  const check = useMemo(
    () => pageCheckProject({ statuses, milestones, plans, pages, tickets }),
    [statuses, milestones, plans, pages, tickets],
  );
  return useCallback((parsed: ParsedPage) => problemsOf(parsed, check), [check]);
}
