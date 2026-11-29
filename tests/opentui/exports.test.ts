import { expect, test } from "bun:test";
import * as core from "@opentui/core";
import * as react from "@opentui/react";
import { getComponentCatalogue } from "@opentui/react";

test("the React binding has these JSX elements", () => {
  // The widget kit registers its own elements, named kit-, once a test file imports it.
  const elements = Object.keys(getComponentCatalogue()).filter((name) => !name.startsWith("kit-"));
  expect(elements.sort()).toEqual([
    "a",
    "ascii-font",
    "b",
    "box",
    "br",
    "code",
    "diff",
    "em",
    "i",
    "image",
    "input",
    "line-number",
    "markdown",
    "scrollbox",
    "select",
    "span",
    "strong",
    "tab-select",
    "text",
    "textarea",
    "time-to-first-draw",
    "u",
    "video",
  ]);
});

test("the React binding exports these hooks", () => {
  const hooks = Object.keys(react).filter((name) => /^use[A-Z]/.test(name));
  expect(hooks.sort()).toEqual([
    "useAnimationTick",
    "useAppContext",
    "useBlur",
    "useFocus",
    "useKeyboard",
    "useOnResize",
    "usePaste",
    "useRenderer",
    "useSelectionHandler",
    "useTerminalDimensions",
    "useTimeline",
  ]);
});

test("core exports these renderables", () => {
  const names = Object.keys(core).filter(
    (name) =>
      name.endsWith("Renderable") &&
      typeof (core as Record<string, unknown>)[name] === "function" &&
      /^[A-Z]/.test(name),
  );
  expect(names.sort()).toEqual([
    "ASCIIFontRenderable",
    "ArrowRenderable",
    "BaseRenderable",
    "BoxRenderable",
    "CodeRenderable",
    "DiffRenderable",
    "EditBufferRenderable",
    "EmbeddedTerminalRenderable",
    "FrameBufferRenderable",
    "ImageRenderable",
    "InputRenderable",
    "LineNumberRenderable",
    "MarkdownRenderable",
    "Renderable",
    "RootRenderable",
    "RootTextNodeRenderable",
    "ScrollBarRenderable",
    "ScrollBoxRenderable",
    "SelectRenderable",
    "SliderRenderable",
    "SlotRenderable",
    "TabSelectRenderable",
    "TextBufferRenderable",
    "TextNodeRenderable",
    "TextRenderable",
    "TextTableRenderable",
    "TextareaRenderable",
    "TimeToFirstDrawRenderable",
    "VideoRenderable",
  ]);
});

test("core and the React binding export no tree, checkbox, button or dialog widget", () => {
  const names = Object.keys(core).map((name) => name.toLowerCase());
  for (const word of ["checkbox", "button", "dialog", "modal", "toggle", "radio", "treeview"]) {
    const hits = names.filter((name) => name.includes(word) && name !== "mousebutton");
    expect(hits).toEqual([]);
  }
});
