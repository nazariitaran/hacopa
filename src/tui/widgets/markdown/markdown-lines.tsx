import { type BoxRenderable, TextAttributes } from "@opentui/core";
import { useCallback, useMemo, useState } from "react";
import { parsePage } from "../../../core/markdown/segments.ts";
import { sanitize } from "../../../core/sanitize.ts";
import { useColours, useIcons } from "../../theme.tsx";
import { given } from "../given.ts";
import { useScreenSize } from "../screen-size.ts";
import { layoutPage } from "./layout.ts";
import type { PageLayout, PageLine, ReaderData, RunStyle } from "./runs.ts";

function attributesOf(style: RunStyle): number {
  let attributes = TextAttributes.NONE;
  if (style.bold === true) attributes |= TextAttributes.BOLD;
  if (style.italic === true) attributes |= TextAttributes.ITALIC;
  if (style.underline === true) attributes |= TextAttributes.UNDERLINE;
  if (style.strike === true) attributes |= TextAttributes.STRIKETHROUGH;
  return attributes;
}

/** One pre-laid-out read-only markdown line, drawn with themed, escape-sanitized spans. */
export function MarkdownLine(props: { readonly line: PageLine; readonly bg?: string }) {
  const { line, bg } = props;
  const colours = useColours();
  if (line.runs.length === 0) {
    return (
      <text fg={colours.text} {...given({ bg })} wrapMode="none" height={1}>
        {" "}
      </text>
    );
  }
  const spans = [];
  let runNumber = 0;
  for (const run of line.runs) {
    const look = {
      fg: colours[run.style.fg],
      ...given({ bg: run.style.bg !== undefined ? colours[run.style.bg] : bg }),
      attributes: attributesOf(run.style),
    };
    const key = `run-${runNumber++}`;
    spans.push(
      run.style.link === undefined ? (
        <span key={key} {...look}>
          {sanitize(run.text)}
        </span>
      ) : (
        <a key={key} href={run.style.link} {...look}>
          {sanitize(run.text)}
        </a>
      ),
    );
  }
  return (
    <text fg={colours.text} {...given({ bg })} wrapMode="none" height={1}>
      {spans}
    </text>
  );
}

export interface MarkdownLinesProps {
  /** Raw markdown source, rendered read-only via `layoutPage()`. */
  readonly body: string;
  /** Layout width in display cells; when omitted, measures its own box width. */
  readonly width?: number;
  /** Optional precomputed layout; avoids laying out twice when the caller already measured it. */
  readonly layout?: PageLayout;
  /** Optional reader data (project, links) for read-only rendering. */
  readonly data?: Partial<ReaderData>;
  /** Optional background colour for runs that have no background of their own. */
  readonly bg?: string;
}

/**
 * Read-only markdown drawn as plain lines of themed, escape-sanitized spans via `layoutPage()`,
 * without a nested `<Reader>` scroll container or keymap layers.
 */
export function MarkdownLines(props: MarkdownLinesProps) {
  const { body, data, bg } = props;
  const icons = useIcons();
  const { width: screenWidth } = useScreenSize();
  const [measured, setMeasured] = useState<number | undefined>(undefined);
  const width = props.width ?? measured ?? Math.max(10, screenWidth - 6);

  const onSize = useCallback(
    function (this: BoxRenderable) {
      if (props.width !== undefined) return;
      if (this.width > 0) setMeasured((current) => (current === this.width ? current : this.width));
    },
    [props.width],
  );

  const parsed = useMemo(
    () => (props.layout === undefined ? parsePage(body) : undefined),
    [body, props.layout],
  );
  const sourceLines = useMemo(
    () => (props.layout === undefined ? body.split("\n") : []),
    [body, props.layout],
  );
  const layout = useMemo(
    () =>
      props.layout ??
      layoutPage(parsed ?? parsePage(body), {
        width,
        icons,
        readOnly: true,
        sourceLine: (line) => sourceLines[line] ?? "",
        ...(data === undefined ? {} : { data }),
      }),
    [props.layout, parsed, body, width, icons, sourceLines, data],
  );

  const elements = [];
  let lineNumber = 0;
  for (const line of layout.lines) {
    elements.push(<MarkdownLine key={`line-${lineNumber++}`} line={line} {...given({ bg })} />);
  }

  return (
    <box flexDirection="column" flexShrink={0} onSizeChange={onSize}>
      {elements}
    </box>
  );
}
