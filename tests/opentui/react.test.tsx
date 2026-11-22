import { afterEach, beforeEach, expect, test } from "bun:test";
import { ScrollBarRenderable, SliderRenderable } from "@opentui/core";
import { type ReactNode, useState } from "react";
import { extendForFile, renderersPerTest, step } from "./harness.ts";

const mount = renderersPerTest();

let errors: string[] = [];
const originalError = console.error;
beforeEach(() => {
  errors = [];
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
});
afterEach(() => {
  console.error = originalError;
});

type Mode = "content" | "other content" | "children" | "other children" | "undefined" | "null";

function SwitchingText({
  start,
  onSetter,
}: {
  start: Mode;
  onSetter: (set: (m: Mode) => void) => void;
}) {
  const [mode, setMode] = useState<Mode>(start);
  onSetter(setMode);
  switch (mode) {
    case "content":
      return <text key="t" content="from prop" />;
    case "other content":
      return <text key="t" content="prop two" />;
    case "children":
      return <text key="t">from children</text>;
    case "other children":
      return <text key="t">children two</text>;
    case "undefined":
      return <text key="t" content={undefined as unknown as string} />;
    case "null":
      return <text key="t" content={null as unknown as string} />;
  }
}

async function switchText(start: Mode, next: Mode) {
  let setMode: (m: Mode) => void = () => {};
  const setup = await mount(
    <SwitchingText
      start={start}
      onSetter={(set) => {
        setMode = set;
      }}
    />,
  );
  const before = setup.captureCharFrame();
  const after = await step(setup, () => setMode(next));
  const later = await step(setup, () => setMode("other content"));
  return { before, after, later };
}

const NATIVE_TEXT_ERROR = "Native scene text requires a string or branded StyledText";

for (const next of ["children", "undefined", "null"] as const) {
  test(`a text that drops its content prop (to ${next}) fails and the binding replaces the tree with the error`, async () => {
    const { before, after, later } = await switchText("content", next);
    expect(before).toContain("from prop");
    expect(after).toContain("TypeError: Native scene text");
    expect(after).not.toContain("from prop");
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain(NATIVE_TEXT_ERROR);
    // The tree under the error boundary is gone, so later state changes draw nothing new.
    expect(later).not.toContain("prop two");
  });
}

test("a text that goes from children to the content prop draws the content", async () => {
  const { before, after, later } = await switchText("children", "content");
  expect(before).toContain("from children");
  expect(after).toContain("from prop");
  expect(later).toContain("prop two");
  expect(errors).toEqual([]);
});

test("a text that keeps one convention updates without errors", async () => {
  const content = await switchText("content", "other content");
  expect(content.after).toContain("prop two");
  const children = await switchText("children", "other children");
  expect(children.after).toContain("children two");
  expect(errors).toEqual([]);
});

test("a text whose content starts undefined accepts a string later", async () => {
  const { before, after } = await switchText("undefined", "content");
  expect(before.trim()).toBe("");
  expect(after).toContain("from prop");
  expect(errors).toEqual([]);
});

function ThreeInputs({
  start,
  onSetter,
}: {
  start: number;
  onSetter: (set: (i: number) => void) => void;
}) {
  const [index, setIndex] = useState(start);
  onSetter(setIndex);
  return (
    <box flexDirection="column">
      {[0, 1, 2].map((i) => (
        <input key={i} id={`input-${i}`} width={20} focused={index === i} />
      ))}
    </box>
  );
}

async function mountInputs(
  start: number,
  options: { useMouse?: boolean; autoFocus?: boolean } = {},
) {
  let setIndex: (i: number) => void = () => {};
  const setup = await mount(
    <ThreeInputs
      start={start}
      onSetter={(set) => {
        setIndex = set;
      }}
    />,
    options,
  );
  const focusedId = () => setup.renderer.currentFocusedRenderable?.id ?? null;
  const rows = () =>
    setup
      .captureCharFrame()
      .split("\n")
      .slice(0, 3)
      .map((row) => row.trim());
  return { setup, focusedId, rows, setIndex: (i: number) => setIndex(i) };
}

test("the focused prop moves focus between inputs, and typed text goes to the focused one", async () => {
  const { setup, focusedId, rows, setIndex } = await mountInputs(0);
  expect(focusedId()).toBe("input-0");
  await step(setup, () => setup.mockInput.pressKey("a"));
  await step(setup, () => setIndex(1));
  expect(focusedId()).toBe("input-1");
  await step(setup, () => setup.mockInput.pressKey("b"));
  await step(setup, () => setIndex(2));
  expect(focusedId()).toBe("input-2");
  await step(setup, () => setup.mockInput.pressKey("c"));
  expect(rows()).toEqual(["a", "b", "c"]);
});

test("with no input focused by prop, typed text goes nowhere", async () => {
  const { setup, focusedId, rows } = await mountInputs(-1);
  expect(focusedId()).toBe(null);
  await step(setup, () => setup.mockInput.pressKey("x"));
  expect(rows()).toEqual(["", "", ""]);
});

test("with the mouse on, a click focuses an input that the focused prop does not name", async () => {
  const { setup, focusedId, rows } = await mountInputs(-1, { useMouse: true });
  await setup.mockMouse.click(2, 1);
  await setup.renderOnce();
  expect(focusedId()).toBe("input-1");
  await step(setup, () => setup.mockInput.pressKey("x"));
  expect(rows()).toEqual(["", "x", ""]);
});

test("with autoFocus off, a click leaves focus to the focused prop", async () => {
  const { setup, focusedId } = await mountInputs(0, { useMouse: true, autoFocus: false });
  await setup.mockMouse.click(2, 1);
  await setup.renderOnce();
  expect(focusedId()).toBe("input-0");
});

declare module "@opentui/react" {
  interface OpenTUIComponents {
    "probe-slider": typeof SliderRenderable;
    "probe-scrollbar": typeof ScrollBarRenderable;
  }
}
extendForFile({ "probe-slider": SliderRenderable, "probe-scrollbar": ScrollBarRenderable });

function WithState<T>(props: {
  initial: T;
  onSetter: (set: (value: T) => void) => void;
  render: (value: T) => ReactNode;
}) {
  const [value, setValue] = useState(props.initial);
  props.onSetter(setValue);
  return props.render(value);
}

async function mountWithState<T>(
  initial: T,
  render: (value: T) => ReactNode,
  options: { useMouse?: boolean } = {},
) {
  let set: (value: T) => void = () => {};
  const setup = await mount(
    <WithState
      initial={initial}
      onSetter={(setter) => {
        set = setter;
      }}
      render={render}
    />,
    options,
  );
  return { setup, set: (value: T) => set(value) };
}

test("a slider keeps the onChange it was created with; a click on it reports a value", async () => {
  const calls: string[] = [];
  const { setup, set } = await mountWithState(
    "first",
    (label) => (
      <probe-slider
        orientation="horizontal"
        width={20}
        height={1}
        min={0}
        max={100}
        value={0}
        viewPortSize={10}
        onChange={(value: number) => calls.push(`${label}:${value}`)}
      />
    ),
    { useMouse: true },
  );
  await setup.mockMouse.click(15, 0);
  await step(setup, () => set("second"));
  await setup.mockMouse.click(5, 0);
  await setup.renderOnce();
  expect(calls.length).toBe(2);
  expect(calls.every((call) => call.startsWith("first:"))).toBe(true);
});

test("a slider's value prop does update from React", async () => {
  let slider: SliderRenderable | null = null;
  const { setup, set } = await mountWithState(10, (value) => (
    <probe-slider
      ref={(r: SliderRenderable | null) => {
        slider = r;
      }}
      orientation="horizontal"
      width={20}
      height={1}
      min={0}
      max={100}
      value={value}
    />
  ));
  await step(setup, () => set(80));
  expect((slider as SliderRenderable | null)?.value).toBe(80);
});

test("a scrollbar keeps the onChange it was created with; arrow keys and clicks move it", async () => {
  const calls: string[] = [];
  let bar: ScrollBarRenderable | null = null;
  const { setup, set } = await mountWithState(
    "first",
    (label) => (
      <probe-scrollbar
        ref={(r: ScrollBarRenderable | null) => {
          bar = r;
        }}
        orientation="vertical"
        width={1}
        height={8}
        onChange={(position: number) => calls.push(`${label}:${position}`)}
      />
    ),
    { useMouse: true },
  );
  const scrollbar = bar as ScrollBarRenderable | null;
  if (scrollbar === null) throw new Error("the scrollbar did not mount");
  scrollbar.focus();
  scrollbar.scrollSize = 100;
  scrollbar.viewportSize = 10;
  await step(setup, () => setup.mockInput.pressArrow("down"));
  await step(setup, () => set("second"));
  await step(setup, () => setup.mockInput.pressArrow("down"));
  await setup.mockMouse.click(0, 6);
  await setup.renderOnce();
  expect(calls.length).toBe(3);
  expect(calls.every((call) => call.startsWith("first:"))).toBe(true);
  expect(scrollbar.scrollPosition).toBeGreaterThan(10);
});

function Boom(): never {
  throw new Error("boom in render");
}

test("an error thrown while rendering a component is drawn on screen and reported to console.error", async () => {
  const setup = await mount(<Boom />, { width: 60, height: 10 });
  expect(setup.captureCharFrame()).toContain("Error: boom in render");
  expect(errors.some((e) => e.includes("boom in render"))).toBe(true);
});
