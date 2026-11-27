import { TextAttributes } from "@opentui/core";
import { cloneElement, Fragment, isValidElement, type ReactNode } from "react";
import { sanitize } from "../../core/sanitize.ts";
import { useColours } from "../theme.tsx";
import type { Align, LinePart } from "./cut.ts";
import { given } from "./given.ts";
import "./renderables.ts";

type Plain = string | number | boolean | null | undefined;

function cleanInto(child: unknown, out: ReactNode[], path: string): void {
  if (child === null || child === undefined || typeof child === "boolean") return;
  if (typeof child === "string") {
    out.push(sanitize(child));
  } else if (typeof child === "number") {
    out.push(String(child));
  } else if (Array.isArray(child)) {
    for (const [i, each] of child.entries()) cleanInto(each, out, `${path}.${i}`);
  } else if (isValidElement<{ children?: unknown }>(child) && child.type === Fragment) {
    cleanInto(child.props.children, out, `${path}.${String(child.key ?? "")}`);
  } else if (isValidElement(child) && child.type === Span) {
    out.push(cloneElement(child, { key: `${path}.${String(child.key ?? "")}` }));
  } else {
    throw new Error("a Text takes only strings, numbers, Spans and fragments of them");
  }
}

/**
 * Stored content reaches the terminal only through here: every string, at any depth of fragments
 * and arrays, has its escape sequences stripped.
 */
function clean(children: unknown): ReactNode[] {
  const out: ReactNode[] = [];
  cleanInto(children, out, "");
  return out;
}

function attributes(bold: boolean | undefined): number {
  return bold === true ? TextAttributes.BOLD : TextAttributes.NONE;
}

export interface SpanProps {
  readonly children?: Plain | readonly Plain[];
  readonly fg?: string;
  readonly bg?: string;
  readonly bold?: boolean;
}

/** A coloured stretch inside a `Text`. */
export function Span({ children, fg, bg, bold }: SpanProps) {
  return (
    <span {...given({ fg, bg })} attributes={attributes(bold)}>
      {clean(children)}
    </span>
  );
}

export interface TextProps {
  /**
   * Strings, numbers, `Span`s, and fragments and arrays of them; any other element throws. The type
   * cannot say so: OpenTUI's binding types every JSX element as `ReactNode`.
   */
  readonly children?: ReactNode;
  /** The theme's text colour unless given. */
  readonly fg?: string;
  readonly bg?: string;
  readonly bold?: boolean;
  readonly wrap?: "word" | "char" | "none";
}

/** Text that may wrap over several lines. It takes children only, strings and `Span`s. */
export function Text({ children, fg, bg, bold, wrap }: TextProps) {
  const colours = useColours();
  return (
    <text
      fg={fg ?? colours.text}
      {...given({ bg })}
      attributes={attributes(bold)}
      wrapMode={wrap ?? "word"}
    >
      {clean(children)}
    </text>
  );
}

export interface LineProps {
  readonly children?: Plain | readonly Plain[];
  /** The theme's text colour unless given. */
  readonly fg?: string;
  readonly bg?: string;
  readonly bold?: boolean;
  readonly align?: Align | undefined;
  /** A fixed width. In a row, a line needs `width` or `grow`; in a column it takes the column's width. */
  readonly width?: number;
  /** With `width`, gives up cells when the row has too few. */
  readonly shrink?: boolean;
  /** Shares the row's free width with the other growing children. */
  readonly grow?: boolean;
  /** With `grow`, the least width. */
  readonly minWidth?: number;
  /**
   * Gives up cells down to this width when the row has too few, from `width` or, with `grow`, from
   * `minWidth`; the lines of a row that have one give up their cells above it in one proportion.
   * It takes over from `shrink`, and never widens a `width`.
   */
  readonly shrinkTo?: number;
}

function joined(children: LineProps["children"]): string {
  const parts = Array.isArray(children) ? children : [children];
  return parts
    .map((part) => (part === null || part === undefined || typeof part === "boolean" ? "" : part))
    .join("");
}

/**
 * The flex properties of a row's child that is a line or laid out as one: `width`, `shrink`,
 * `minWidth` and `shrinkTo` as `LineProps` has them, growing when there is no `width`.
 */
export function flexLayout(size: Pick<LineProps, "width" | "shrink" | "minWidth" | "shrinkTo">) {
  const { width, shrink, minWidth, shrinkTo } = size;
  if (shrinkTo !== undefined) {
    const from = width ?? minWidth ?? 0;
    // Shrinking in proportion to the cells above `shrinkTo`, rather than to the width, brings every
    // such child down to it together: the layout's shrink is not exact once one child stops early.
    const flexShrink = from > shrinkTo ? (from - shrinkTo) / from : 0;
    return width !== undefined
      ? { width, flexShrink, minWidth: Math.min(shrinkTo, width) }
      : { flexGrow: 1, flexShrink, flexBasis: from, minWidth: shrinkTo };
  }
  if (width !== undefined) return { width, flexShrink: shrink === true ? 1 : 0 };
  // Without `flexBasis: 0` a growing child would take its content's width.
  return { flexGrow: 1, flexBasis: 0, minWidth: minWidth ?? 0 };
}

/** One line, cut at the end with `…` to the width it gets. Line breaks and tabs become spaces. */
export function Line(props: LineProps) {
  const { children, fg, bg, bold, align, width, grow } = props;
  const colours = useColours();
  const layout = width !== undefined || grow === true ? flexLayout(props) : {};
  return (
    <kit-line
      text={joined(children)}
      fg={fg ?? colours.text}
      {...given({ align, bg })}
      attributes={attributes(bold)}
      height={1}
      {...layout}
    />
  );
}

export interface PartsLineProps {
  readonly parts: readonly LinePart[];
  /** The theme's text colour unless given. */
  readonly fg?: string;
  /** The colour of each part's `lead` cells, such as a hint's key. */
  readonly leadFg?: string;
}

/**
 * One line of parts two spaces apart, taking its column's width: as many as fit, by `keep`, highest
 * first (`fitParts`), at every layout.
 */
export function PartsLine({ parts, fg, leadFg }: PartsLineProps) {
  const colours = useColours();
  return <kit-line parts={parts} fg={fg ?? colours.text} {...given({ leadFg })} height={1} />;
}
