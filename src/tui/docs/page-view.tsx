import { useCallback, useMemo } from "react";
import { pageCheckProject } from "../../core/markdown/page-check.ts";
import type { ParsedPage } from "../../core/markdown/segments.ts";
import type { PageSummary } from "../../core/page.ts";
import type { AppStore, PageBody, ProjectState } from "../state/app-state.ts";
import { problemsOf } from "../state/doc-editor.ts";
import type { Step } from "../widgets/commands.ts";
import type { FocusProps } from "../widgets/controls.ts";
import { Reader } from "../widgets/markdown/reader.tsx";
import { usePageData } from "./reader-data.ts";

/**
 * A page's body in the reader, under its name. Until the body has been read the reader is blank;
 * each page gets a reader of its own, so it opens scrolled to the top.
 */
export function PageView(
  props: FocusProps & {
    readonly app: AppStore;
    readonly project: ProjectState;
    readonly page: PageSummary;
    /** Where focus lands in the reader when it takes it, as the reader's `entry`. */
    readonly entry?: Step | undefined;
  },
) {
  const { app, project, page, entry, ...focus } = props;
  const { statuses, pages, tickets } = project;
  const body: PageBody | undefined = project.bodies.get(page.id);
  const data = usePageData(app, project, page.id);
  const check = useMemo(
    () => pageCheckProject({ statuses, pages, tickets }),
    [statuses, pages, tickets],
  );
  const countProblems = useCallback(
    (parsed: ParsedPage) => problemsOf(parsed, check).length,
    [check],
  );
  return (
    <Reader
      key={page.id}
      title={page.name}
      body={body === undefined ? undefined : body.body}
      problems={countProblems}
      data={data}
      {...(entry === undefined ? {} : { entry })}
      {...focus}
    />
  );
}
