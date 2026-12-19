import { describe, expect, test } from "bun:test";
import { type Renderable, TextRenderable } from "@opentui/core";
import {
  MarkdownLine,
  MarkdownLines,
} from "../../../../src/tui/widgets/markdown/markdown-lines.tsx";
import { mountPerTest, step } from "../../render.ts";
import { inKit, lines } from "../helpers.tsx";
import { laidOut } from "./helpers.ts";

const mount = mountPerTest();

function texts(node: Renderable): TextRenderable[] {
  const found = node instanceof TextRenderable ? [node] : [];
  return [...found, ...node.getChildren().flatMap((child) => texts(child as Renderable))];
}

describe("MarkdownLine", () => {
  test("a web link's text is a terminal hyperlink to its URL; a link to a page or a path is not", async () => {
    const [line] = laidOut("[docs](https://x.y/docs) me@x.io [[Page]] [rel](Install)", 80).lines;
    if (line === undefined) throw new Error("no line laid out");
    const setup = await mount(inKit(<MarkdownLine line={line} />), { width: 80, height: 1 });
    await step(setup);
    expect(setup.captureCharFrame()).toContain("docs me@x.io Page rel");
    const links = texts(setup.renderer.root)
      .flatMap((text) => text.textNode.gatherWithInheritedStyle())
      .filter((chunk) => chunk.text.trim() !== "")
      .map((chunk) => [chunk.text.trim(), chunk.link?.url]);
    expect(links).toEqual([
      ["docs", "https://x.y/docs"],
      ["me@x.io", "mailto:me@x.io"],
      ["Page", undefined],
      ["rel", undefined],
    ]);
  });
});

test("MarkdownLines wraps a code block wider than its room, as nothing there scrolls it", async () => {
  const body = "```\n0123456789abcdefghij\n```";
  const setup = await mount(inKit(<MarkdownLines body={body} width={12} />), {
    width: 12,
    height: 4,
  });
  expect(lines(setup.captureCharFrame()).slice(0, 3)).toEqual([" 0123456789", " abcdefghij", ""]);
});
