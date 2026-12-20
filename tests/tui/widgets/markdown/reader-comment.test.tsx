import { describe, expect, test } from "bun:test";
import { CliRenderEvents } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import type { PageThreadAnchor } from "../../../../src/core/entities/comment.ts";
import { Reader } from "../../../../src/tui/widgets/markdown/reader.tsx";
import { Line } from "../../../../src/tui/widgets/text.tsx";
import { footerOf, mountApp } from "../../commands/harness.tsx";
import { mountPerTest, step } from "../../render.ts";
import { cellOf } from "../helpers.tsx";
import { mountReader } from "./reader-helpers.tsx";

const mount = mountPerTest();

/** A reader that records the anchors of each comment asked for. */
async function commenting(body: string) {
  const commented: (readonly PageThreadAnchor[])[] = [];
  const mounted = await mountReader(mount, {
    body,
    onComment: (anchors) => commented.push(anchors),
  });
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) =>
    step(mounted.setup, () => mounted.setup.mockMouse.drag(from.x, from.y, to.x, to.y));
  return { ...mounted, commented, drag };
}

describe("c on a mouse selection", () => {
  test("in one paragraph asks for a comment with one anchor, its quote and segment", async () => {
    const { setup, press, commented, drag } = await commenting(
      "Some **bold** words in a paragraph.",
    );
    const words = cellOf(setup, "words");
    await drag(words, { x: words.x + 4, y: words.y });
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("words");
    await press("c");
    expect(commented).toEqual([[expect.objectContaining({ quote: "words", segmentKey: "0:0:0" })]]);
  });

  test("across paragraphs asks for one comment with an anchor per segment", async () => {
    const { setup, press, commented, drag } = await commenting(
      "First paragraph text.\n\nSecond paragraph text.",
    );
    const end = cellOf(setup, "Second", "Second paragraph");
    await drag(cellOf(setup, "paragraph", "First paragraph"), { x: end.x + 5, y: end.y });
    await press("c");
    expect(commented.map((anchors) => anchors.map((a) => [a.segmentKey, a.quote]))).toEqual([
      [
        ["0:0:0", "paragraph text."],
        ["0:1:0", "Second"],
      ],
    ]);
  });

  test("across a closed expander leaves out what it hides", async () => {
    const { setup, press, commented, drag } = await commenting(
      [
        "Before expander.",
        "",
        "::: details Collapsed",
        "Hidden inside expander.",
        ":::",
        "",
        "After expander.",
      ].join("\n"),
    );
    const end = cellOf(setup, "After");
    await drag(cellOf(setup, "Before"), { x: end.x + 4, y: end.y });
    await press("c");
    expect(commented.map((anchors) => anchors.map((a) => a.quote))).toEqual([
      ["Before expander.", "After"],
    ]);
  });

  test("with nothing selected, or only the page's title, asks for no comment", async () => {
    const { setup, press, commented, drag } = await commenting("Page body text.");
    await press("c");
    const title = cellOf(setup, "A page");
    await drag(title, { x: title.x + 5, y: title.y });
    await press("c");
    expect(commented).toEqual([]);
  });
});

test("the footer offers Comment once a selection that began outside the reader reaches its text", async () => {
  const { setup } = await mountApp(mount, {
    renderer: { width: 60, height: 14 },
    children: (
      <box flexDirection="column" flexShrink={0}>
        <Line>Outside the reader</Line>
        <box height={8} flexShrink={0}>
          <Reader title="A page" body="Alpha beta gamma." focused onComment={() => {}} />
        </box>
      </box>
    ),
  });
  const outside = cellOf(setup, "Outside");
  const beta = cellOf(setup, "beta");
  await step(setup, () => setup.mockMouse.pressDown(outside.x, outside.y));
  await step(setup, () => setup.mockMouse.moveTo(outside.x + 6, outside.y));
  expect(setup.renderer.getSelection()?.getSelectedText()).toBe("Outside");
  expect(footerOf(await step(setup))).not.toContain("Comment");
  // The selection held text all along, so only the reader can say it now covers its own.
  await step(setup, () => setup.mockMouse.moveTo(beta.x + 3, beta.y));
  const reached = await step(setup, () => setup.mockMouse.release(beta.x + 3, beta.y));
  expect(footerOf(reached)).toContain("c Comment");
});

test("the reader checks the mouse selection on each frame only while it is active", async () => {
  let on = true;
  const listeners = new Set<() => void>();
  const active: ReactiveMatcher = {
    get: () => on,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const turn = (next: boolean) => {
    on = next;
    for (const listener of listeners) listener();
  };
  const { setup } = await mountReader(mount, {
    body: "Alpha beta gamma",
    onComment: () => {},
    active,
  });
  const frames = () => setup.renderer.listenerCount(CliRenderEvents.FRAME);
  const listening = frames();
  await step(setup, () => turn(false));
  expect(frames()).toBe(listening - 1);
  await step(setup, () => turn(true));
  expect(frames()).toBe(listening);
});
