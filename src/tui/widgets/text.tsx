import { TextAttributes } from "@opentui/core";
import { Children, type ReactNode } from "react";
import { sanitize } from "../../core/sanitize.ts";
import { useColours } from "../theme.tsx";
import type { Align } from "./cut.ts";
import { given } from "./given.ts";
import "./renderables.ts";

type Plain = string | number | boolean | null | undefined;

/** Stored content reaches the terminal only through here, with every escape sequence stripped. */
function clean(children: ReactNode): ReactNode[] {
  return (
    Children.map(children, (child) => {
      if (typeof child === "string") return sanitize(child);
      if (typeof child === "number") return String(child);
      return child;
    }) ?? []
  );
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
      {clean(children as ReactNode)}
    </span>
  );
}

export interface TextProps {
  /** Strings, numbers and `Span`s. */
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
  /** Shares the row's free width with the other growing children. */
  readonly grow?: boolean;
  /** With `grow`, the least width. */
  readonly minWidth?: number;
}

function joined(children: LineProps["children"]): string {
  const parts = Array.isArray(children) ? children : [children];
  return parts
    .map((part) => (part === null || part === undefined || typeof part === "boolean" ? "" : part))
    .join("");
}

/** One line, cut at the end with `…` to the width it gets. Line breaks and tabs become spaces. */
export function Line({ children, fg, bg, bold, align, width, grow, minWidth }: LineProps) {
  const colours = useColours();
  const layout =
    width !== undefined
      ? { width, flexShrink: 0 }
      : grow === true
        ? { flexGrow: 1, flexBasis: 0, minWidth: minWidth ?? 0 }
        : {};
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
