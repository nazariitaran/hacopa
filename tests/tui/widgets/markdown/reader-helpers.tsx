import type { Renderable } from "@opentui/core";
import type { ManualClock, TestRendererSetup } from "@opentui/core/testing";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import type { PageThread, PageThreadAnchor } from "../../../../src/core/entities/comment.ts";
import { createAnchor } from "../../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../../src/core/markdown/segments.ts";
import { rendererColours } from "../../../../src/tui/theme.tsx";
import { KitPageLineRenderable } from "../../../../src/tui/widgets/markdown/page-line.ts";
import { Reader, type ReaderProps } from "../../../../src/tui/widgets/markdown/reader.tsx";
import type { RevealThreadRequest } from "../../../../src/tui/widgets/markdown/reader-model.ts";
import { DARK_LOOK, type mountPerTest, step } from "../../render.ts";
import { inKit, lines } from "../helpers.tsx";

export const READER_SIZE = { width: 40, height: 12, ...rendererColours(DARK_LOOK) };

/** The text inside the reader's padded viewport on each of its `viewport` rows. */
export function shownRows(frame: string, viewport: number): string[] {
  return lines(frame)
    .slice(1, 1 + viewport)
    .map((line) => line.slice(2, -3).trimEnd());
}

/** The renderables that draw the reader's lines, in tree order. */
export function pageLines(setup: TestRendererSetup): KitPageLineRenderable[] {
  const found: KitPageLineRenderable[] = [];
  const visit = (node: Renderable) => {
    if (node instanceof KitPageLineRenderable) found.push(node);
    for (const child of node.getChildren()) visit(child as Renderable);
  };
  visit(setup.renderer.root);
  return found;
}

/** An open thread anchored to the first place `quote` stands in `body`. */
export function threadOn(
  id: number,
  body: string,
  quote: string,
  options: { resolved?: boolean; detached?: boolean } = {},
): PageThread {
  const segments = segmentsOf(parsePage(body));
  for (const [index, segment] of segments.entries()) {
    const at = segment.text.indexOf(quote);
    if (at < 0) continue;
    const anchor = createAnchor(segments, index, at, at + quote.length);
    if (anchor === undefined) continue;
    return {
      id,
      pageId: 1,
      resolved: options.resolved ?? false,
      anchors: [{ ...anchor, detached: options.detached ?? false }],
      comments: [],
      created: "2026-01-01T00:00:00.000Z",
      updated: "2026-01-01T00:00:00.000Z",
    };
  }
  throw new Error(`no segment holds ${JSON.stringify(quote)}`);
}

type Props = Partial<ReaderProps> & { readonly body: ReaderProps["body"] };

/** A focused reader named "A page", drawn once its command layers are registered. */
export async function mountReader(
  mount: ReturnType<typeof mountPerTest>,
  props: Props,
  extra: { clock?: ManualClock; width?: number; height?: number } = {},
) {
  const setup = await mount(inKit(<Reader title="A page" focused {...props} />), {
    ...READER_SIZE,
    ...extra,
  });
  await step(setup);
  const press = (key: string, modifiers?: { shift?: boolean; ctrl?: boolean }) =>
    step(setup, () => setup.mockInput.pressKey(key, modifiers));
  return { setup, press };
}

interface ThreadProps {
  readonly threads?: readonly PageThread[];
  readonly activeThreadId?: number | null;
  readonly revealThreadId?: RevealThreadRequest | null;
}

/** The thread props a test changes after the reader is drawn, as the app's state would. */
export function threadStore(initial: ThreadProps) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next: Partial<ThreadProps>) {
      state = { ...state, ...next };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** A reader whose thread props come from a `threadStore`. */
export function ThreadedReader(props: {
  body: string;
  store: ReturnType<typeof threadStore>;
  onActivateThread?: (id: number) => void;
  onComment?: (anchors: readonly PageThreadAnchor[]) => void;
}) {
  const { threads, activeThreadId, revealThreadId } = useSyncExternalStore(
    props.store.subscribe,
    props.store.get,
  );
  return (
    <Reader
      title="A page"
      body={props.body}
      focused
      threads={threads}
      activeThreadId={activeThreadId}
      revealThreadId={revealThreadId}
      onActivateThread={props.onActivateThread}
      onComment={props.onComment}
    />
  );
}

/**
 * The hostile pages that stress the reader's layout: widths, nesting, tabs, tables and control
 * characters. `tests/core/markdown/hostile.test.ts` parses every one of them.
 */
export const LAYOUT_HAZARDS = [
  "all C0 and C1",
  "1 MB of ESC [",
  "bidi and zero width",
  "lone surrogates",
  "1 MB line, one word",
  "1 MB of tabs",
  "1 MB of spaces + x",
  "table 5k cols",
  "list depth 3000, tab indented",
  "quote depth 3000 over 3000 lines",
  "mixed '> - ' depth 2000 on 2000 lines",
  "blocks: 50k nested opens then 50k closes",
];

interface PageSlot {
  show(title: string, body: string): void;
}

function Hostile({ slot }: { slot: PageSlot }) {
  const [page, setPage] = useState({ title: "", body: "" });
  slot.show = (title, body) => setPage({ title, body });
  return <Reader key={page.title} title={page.title} body={page.body} focused />;
}

/** A reader mounted anew for each page `show` gives it, as a newly shown page is. */
export function hostileReader(): { node: ReactNode; show(title: string, body: string): void } {
  const slot: PageSlot = { show: () => {} };
  return { node: inKit(<Hostile slot={slot} />), show: (title, body) => slot.show(title, body) };
}
