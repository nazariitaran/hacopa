import {
  type BoxOptions,
  BoxRenderable,
  parseColor,
  type RenderContext,
  ScrollBarRenderable,
  StyledText,
  type TextChunk,
  type TextOptions,
  TextRenderable,
} from "@opentui/core";
import { extend } from "@opentui/react";
import {
  type Align,
  fit,
  fitParts,
  fitTitle,
  type LinePart,
  lineWidth,
  oneLine,
  takenParts,
} from "./cut.ts";

export interface KitLineOptions extends TextOptions {
  text?: string;
  /** In place of `text`: as many of the parts as fit, by `keep` (`fitParts`). */
  parts?: readonly LinePart[] | undefined;
  /** The colour of each part's `lead` cells. */
  leadFg?: string | undefined;
  align?: Align;
}

/**
 * One line of text cut at the end with `…` to the width its layout gives it, at every layout: the
 * width comes from its parent, never from the text.
 */
export class KitLineRenderable extends TextRenderable {
  private full: string;
  private partList: readonly LinePart[] | undefined;
  private lead: string | undefined;
  private alignment: Align;
  private shown: string;

  constructor(ctx: RenderContext, { text, parts, leadFg, align, ...options }: KitLineOptions) {
    super(ctx, { wrapMode: "none", ...options });
    this.full = oneLine(text ?? "");
    this.partList = parts;
    this.lead = leadFg;
    this.alignment = align ?? "left";
    this.shown = "";
    this.refit();
  }

  set text(value: string) {
    const next = oneLine(value);
    if (next === this.full) return;
    this.full = next;
    this.refit();
  }

  set parts(value: readonly LinePart[] | undefined) {
    this.partList = value;
    this.refit();
  }

  set leadFg(value: string | undefined) {
    if (value === this.lead) return;
    this.lead = value;
    this.shown = "";
    this.refit();
  }

  set align(value: Align | undefined) {
    const next = value ?? "left";
    if (next === this.alignment) return;
    this.alignment = next;
    this.refit();
  }

  protected override onResize(width: number, height: number): void {
    super.onResize(width, height);
    this.refit();
  }

  private refit(): void {
    const text = this.partList === undefined ? this.full : fitParts(this.partList, this.width);
    const next = fit(text, this.width, this.alignment);
    if (next === this.shown) return;
    this.shown = next;
    this.content = this.leadChunks(next) ?? next;
  }

  /** The fitted parts with each one's lead in the lead colour, while every part shows whole. */
  private leadChunks(shown: string): StyledText | undefined {
    const parts = this.partList;
    if (parts === undefined || this.lead === undefined || this.alignment !== "left")
      return undefined;
    const taken = takenParts(parts, this.width).map((index) => parts[index] as LinePart);
    const joined = taken.map((part) => oneLine(part.text)).join("  ");
    if (!shown.startsWith(joined)) return undefined;
    const lead = parseColor(this.lead);
    const chunks: TextChunk[] = [];
    for (const [index, part] of taken.entries()) {
      const text = oneLine(part.text);
      const cells = Math.min(part.lead ?? 0, lineWidth(text));
      const head = [...text].slice(0, cells).join("");
      if (index > 0) chunks.push({ __isChunk: true, text: "  " });
      if (head !== "") chunks.push({ __isChunk: true, text: head, fg: lead });
      chunks.push({ __isChunk: true, text: text.slice(head.length) });
    }
    const rest = shown.slice(joined.length);
    if (rest !== "") chunks.push({ __isChunk: true, text: rest });
    return new StyledText(chunks);
  }
}

export interface KitBoxOptions extends BoxOptions {
  fittedTitle?: string | undefined;
  /** Set by the React binding, which focuses or blurs the box. */
  focused?: boolean;
}

/** A box whose title is shortened to fit, since OpenTUI drops a title that does not. */
export class KitBoxRenderable extends BoxRenderable {
  private full: string | undefined;

  constructor(ctx: RenderContext, { fittedTitle, ...options }: KitBoxOptions) {
    super(ctx, options);
    this.full = fittedTitle;
    this.refit();
  }

  set fittedTitle(value: string | undefined) {
    if (value === this.full) return;
    this.full = value;
    this.refit();
  }

  protected override onResize(width: number, height: number): void {
    super.onResize(width, height);
    this.refit();
  }

  private refit(): void {
    const next = this.full === undefined ? undefined : fitTitle(this.full, this.width);
    if (next !== this.title) this.title = next;
  }
}

declare module "@opentui/react" {
  interface OpenTUIComponents {
    "kit-line": typeof KitLineRenderable;
    "kit-box": typeof KitBoxRenderable;
    "kit-scroll-bar": typeof ScrollBarRenderable;
  }
}

extend({
  "kit-line": KitLineRenderable,
  "kit-box": KitBoxRenderable,
  "kit-scroll-bar": ScrollBarRenderable,
});
