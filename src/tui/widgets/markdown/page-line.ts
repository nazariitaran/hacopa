import {
  type RenderContext,
  StyledText,
  TextAttributes,
  type TextChunk,
  type TextOptions,
  TextRenderable,
} from "@opentui/core";
import { extend } from "@opentui/react";
import { sanitize } from "../../../core/sanitize.ts";
import type { ColourToken, ThemeColours } from "../../../core/themes/tokens.ts";
import { colourOf } from "../colours.ts";
import type { ReaderModel, ShownLine } from "./reader-model.ts";
import { padRuns, type Run, type RunStyle, sliceRuns } from "./runs.ts";

function attributesOf(style: RunStyle): number {
  let attributes = TextAttributes.NONE;
  if (style.bold === true) attributes |= TextAttributes.BOLD;
  if (style.italic === true) attributes |= TextAttributes.ITALIC;
  if (style.underline === true) attributes |= TextAttributes.UNDERLINE;
  if (style.strike === true) attributes |= TextAttributes.STRIKETHROUGH;
  return attributes;
}

/** The runs with the cells from `from` to `to` on `bg`, padded out to `to` when shorter. */
function highlighted(runs: readonly Run[], from: number, to: number, bg: ColourToken): Run[] {
  const filled = padRuns(runs, to, { fg: "text" });
  const inside = sliceRuns(filled, from, to).map((run) =>
    run.style.bg === "searchActive" || run.style.bg === "searchMatch"
      ? run
      : { ...run, style: { ...run.style, bg } },
  );
  return [...sliceRuns(filled, 0, from), ...inside, ...sliceRuns(filled, to, Infinity)];
}

export interface KitPageLineOptions extends TextOptions {
  model: ReaderModel;
  /** Its row in the reader's viewport, from 0. */
  slot: number;
}

/**
 * One row of the reader. It draws the line the model has for its row, whenever the model changes
 * and on every layout, so a scroll or a resize needs no React render.
 */
export class KitPageLineRenderable extends TextRenderable {
  private readerModel: ReaderModel;
  private slotIndex: number;
  private detach: () => void;
  private shownLine: ShownLine | undefined;
  private shownColours: ThemeColours | undefined;
  private shownFocus = false;
  private shownHighlightVersion = -1;
  private shownScrollVersion = 0;

  constructor(ctx: RenderContext, { model, slot, ...options }: KitPageLineOptions) {
    super(ctx, { wrapMode: "none", ...options });
    this.readerModel = model;
    this.slotIndex = slot;
    this.detach = model.attach(this);
    this.refresh();
  }

  set model(value: ReaderModel) {
    if (value === this.readerModel) return;
    this.detach();
    this.readerModel = value;
    this.detach = value.attach(this);
    this.refresh();
  }

  set slot(value: number) {
    if (value === this.slotIndex) return;
    this.slotIndex = value;
    this.refresh();
  }

  /** The reader's model this row draws from, which holds the page's layout. */
  get model(): ReaderModel {
    return this.readerModel;
  }

  /** The page line drawn here, from 0, or undefined below the page's end. */
  get pageLine(): number | undefined {
    return this.shownLine?.index;
  }

  /** The runs drawn here, each with its segment's key and its column in that segment's text. */
  get runs(): readonly Run[] {
    return this.shownLine?.runs ?? [];
  }

  // A row that shows a code block's bar stays `selectable`: OpenTUI clears no selection on a row that
  // is not, and a scroll can bring the bar to a row that already holds one.
  override shouldStartSelection(x: number, y: number): boolean {
    return this.shownLine?.barOnly !== true && super.shouldStartSelection(x, y);
  }

  override getSelectedText(): string {
    return this.shownLine?.barOnly === true ? "" : super.getSelectedText();
  }

  protected override onResize(width: number, height: number): void {
    super.onResize(width, height);
    this.readerModel.setWidth(width);
    this.refresh();
  }

  refresh(): void {
    const model = this.readerModel;
    const shown = model.lineAt(this.slotIndex);
    const colours = model.colours;
    const focused = model.focused;
    const version = shown?.highlightVersion ?? -1;
    const scrollVersion = shown?.scrollVersion ?? 0;
    const same =
      shown?.line === this.shownLine?.line &&
      version === this.shownHighlightVersion &&
      scrollVersion === this.shownScrollVersion &&
      shown?.highlight?.from === this.shownLine?.highlight?.from &&
      shown?.highlight?.to === this.shownLine?.highlight?.to &&
      colours === this.shownColours &&
      (shown?.highlight === undefined || focused === this.shownFocus);
    this.shownLine = shown;
    this.shownColours = colours;
    this.shownFocus = focused;
    this.shownHighlightVersion = version;
    this.shownScrollVersion = scrollVersion;
    if (same && this.content.chunks.length > 0) return;
    this.fg = colours.text;
    const runs =
      shown === undefined
        ? []
        : shown.highlight === undefined
          ? shown.runs
          : highlighted(
              shown.runs,
              shown.highlight.from,
              shown.highlight.to,
              focused ? "selection" : "surface",
            );
    const chunks: TextChunk[] = runs.map((run) => ({
      __isChunk: true,
      text: sanitize(run.text),
      fg: colourOf(colours, run.style.fg),
      ...(run.style.bg === undefined ? {} : { bg: colourOf(colours, run.style.bg) }),
      attributes: attributesOf(run.style),
      ...(run.style.link === undefined ? {} : { link: { url: run.style.link } }),
    }));
    this.content =
      chunks.length === 0
        ? new StyledText([{ __isChunk: true, text: "", fg: colourOf(colours, "text") }])
        : new StyledText(chunks);
  }

  protected override destroySelf(): void {
    this.detach();
    super.destroySelf();
  }
}

declare module "@opentui/react" {
  interface OpenTUIComponents {
    "kit-page-line": typeof KitPageLineRenderable;
  }
}

extend({ "kit-page-line": KitPageLineRenderable });
