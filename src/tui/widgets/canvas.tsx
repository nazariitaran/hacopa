import {
  type FrameBufferOptions,
  FrameBufferRenderable,
  type MouseEvent,
  type OptimizedBuffer,
  type RenderContext,
  TextAttributes,
} from "@opentui/core";
import { extend } from "@opentui/react";
import { useCallback, useLayoutEffect, useRef } from "react";
import { CELL_BOLD, type CellPicture } from "../../core/drawing/picture.ts";
import type { ThemeColours } from "../../core/themes/tokens.ts";
import { useColours } from "../theme.tsx";
import { colourOf } from "./colours.ts";

/** Copies a picture into the buffer from its top-left corner, resolving its tokens in the theme. */
export function copyPicture(
  buffer: OptimizedBuffer,
  picture: CellPicture,
  colours: ThemeColours,
): void {
  const width = Math.min(buffer.width, picture.width);
  const height = Math.min(buffer.height, picture.height);
  if (width < buffer.width || height < buffer.height) {
    buffer.clear(colourOf(colours, "background"));
  }
  const { chars, fg, bg, attributes } = picture;
  for (let y = 0; y < height; y++) {
    const row = y * picture.width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      const char = chars[i] ?? " ";
      // The cell a wide grapheme covers is drawn with it.
      if (char === "") continue;
      const front = colourOf(colours, fg[i] ?? "text");
      const back = colourOf(colours, bg[i] ?? "background");
      const attribute =
        ((attributes[i] ?? 0) & CELL_BOLD) !== 0 ? TextAttributes.BOLD : TextAttributes.NONE;
      const covers = x + 1 < picture.width && chars[i + 1] === "";
      // `setCell` takes one code point a cell wide; `drawText` measures anything else.
      if (char.length === 1 && !covers) {
        buffer.setCell(x, y, char, front, back, attribute);
      } else if (covers && x + 1 >= width) {
        buffer.setCell(x, y, " ", front, back, attribute);
      } else {
        buffer.drawText(char, x, y, front, back, attribute);
      }
    }
  }
}

/** Makes the picture for a canvas this many cells wide and high. */
export type Painter = (width: number, height: number) => CellPicture;

export type KitCanvasOptions = Omit<FrameBufferOptions, "width" | "height"> & {
  width?: FrameBufferOptions["width"] | "auto" | `${number}%`;
  height?: FrameBufferOptions["height"] | "auto" | `${number}%`;
};

/**
 * A frame buffer that draws a picture. A resize gives it a new, cleared buffer, so it paints again
 * from `onResize` and nothing else has to know the size changed.
 */
export class KitCanvasRenderable extends FrameBufferRenderable {
  private painter: Painter | null = null;
  private colours: ThemeColours | null = null;
  // The buffer starts at a placeholder size, which no painter should be asked to draw.
  private laidOut = false;

  constructor(ctx: RenderContext, { width, height, ...options }: KitCanvasOptions) {
    // The buffer is made at once, before layout gives the canvas its size.
    super(ctx, { ...options, width: 1, height: 1 });
    if (width !== undefined) this.width = width;
    if (height !== undefined) this.height = height;
  }

  show(painter: Painter, colours: ThemeColours): void {
    this.painter = painter;
    this.colours = colours;
    this.repaint();
  }

  private repaint(): void {
    if (this.isDestroyed || !this.laidOut || this.painter === null || this.colours === null) return;
    const buffer = this.frameBuffer;
    copyPicture(buffer, this.painter(buffer.width, buffer.height), this.colours);
    this.requestRender();
  }

  protected override onResize(width: number, height: number): void {
    // A canvas laid out with no room keeps its last buffer: a frame buffer cannot be empty.
    if (width <= 0 || height <= 0) return;
    this.laidOut = true;
    super.onResize(width, height);
    this.repaint();
  }
}

declare module "@opentui/react" {
  interface OpenTUIComponents {
    "kit-canvas": typeof KitCanvasRenderable;
  }
}

extend({ "kit-canvas": KitCanvasRenderable });

type Size = number | "auto" | `${number}%`;

export interface CanvasProps {
  /** Called for the canvas's size whenever it is laid out at a new one, and when it changes. */
  readonly painter: Painter;
  readonly width?: Size;
  readonly height?: Size;
  readonly flexGrow?: number;
  readonly flexShrink?: number;
  readonly flexBasis?: number | "auto";
  /** A press, at the cell of the canvas it landed on; the event tells the button. */
  readonly onMouseDown?: CanvasMouseHandler;
  /** A release, as a press is given. */
  readonly onMouseUp?: CanvasMouseHandler;
  readonly onMouseScroll?: (event: MouseEvent) => void;
}

export type CanvasMouseHandler = (x: number, y: number, event: MouseEvent) => void;

/** A picture drawn cell by cell, in the theme's colours. */
export function Canvas({ painter, onMouseDown, onMouseUp, onMouseScroll, ...layout }: CanvasProps) {
  const colours = useColours();
  const ref = useRef<KitCanvasRenderable>(null);
  const handlers = useRef({ onMouseDown, onMouseUp, onMouseScroll });
  handlers.current = { onMouseDown, onMouseUp, onMouseScroll };

  // Painted before the frame that shows the change, so no frame draws the old picture.
  useLayoutEffect(() => {
    ref.current?.show(painter, colours);
  }, [painter, colours]);

  const local = useCallback((event: MouseEvent, handler: CanvasMouseHandler | undefined) => {
    const canvas = ref.current;
    if (canvas !== null) handler?.(event.x - canvas.x, event.y - canvas.y, event);
  }, []);
  const down = useCallback(
    (event: MouseEvent) => local(event, handlers.current.onMouseDown),
    [local],
  );
  const up = useCallback((event: MouseEvent) => local(event, handlers.current.onMouseUp), [local]);
  const scroll = useCallback((event: MouseEvent) => handlers.current.onMouseScroll?.(event), []);

  return (
    <kit-canvas ref={ref} {...layout} onMouseDown={down} onMouseUp={up} onMouseScroll={scroll} />
  );
}
