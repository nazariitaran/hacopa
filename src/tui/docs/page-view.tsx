import type { PageSummary } from "../../core/page.ts";
import type { PageBody } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import type { FocusProps } from "../widgets/controls.ts";
import { ScrollText } from "../widgets/scroll-text.tsx";

export const EMPTY_PAGE = "This page is empty";

/**
 * A page's body as written, under its name. Until the body has been read the view is blank; each
 * page gets a view of its own, so it opens scrolled to the top.
 */
export function PageView(
  props: FocusProps & { readonly page: PageSummary; readonly body: PageBody | undefined },
) {
  const { page, body, ...focus } = props;
  const colours = useColours();
  const text = body === undefined ? "" : (body.body ?? EMPTY_PAGE);
  return (
    <ScrollText
      key={page.id}
      title={page.name}
      text={text}
      {...(body !== undefined && body.body === null ? { fg: colours.mutedText } : {})}
      {...focus}
    />
  );
}
