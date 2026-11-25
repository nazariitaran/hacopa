import { describe, expect, test } from "bun:test";
import type { ScrollBarRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { Fragment, useRef, useState } from "react";
import {
  createGalleryFocus,
  Gallery,
  type GalleryWidget,
  HOSTILE_TITLE,
  WIDGETS,
} from "../../../scripts/widget-gallery.tsx";
import { ICONS } from "../../../src/core/icons.ts";
import { THEMES } from "../../../src/core/themes/registry.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { captureConsole } from "../../../src/tui/console.ts";
import { ErrorBoundary } from "../../../src/tui/error-boundary.tsx";
import { rendererColours } from "../../../src/tui/theme.tsx";
import { List } from "../../../src/tui/widgets/list.tsx";
import { type RowKey, ScrollBar } from "../../../src/tui/widgets/rows.tsx";
import { Line, Span, Text } from "../../../src/tui/widgets/text.tsx";
import { Tree } from "../../../src/tui/widgets/tree.tsx";
import { freshHome } from "../../workspace.ts";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { inKit, lines, lineWith, strayColours } from "./helpers.tsx";

const mount = mountPerTest();

const OSC_52 = "\x1b]52;c;aGFja2Vk\x07";
const RED = "\x1b[31m";
const RESET = "\x1b[0m";

async function mountGallery(themeIndex: number, focused: GalleryWidget) {
  const theme = THEMES[themeIndex];
  if (theme === undefined) throw new Error("no such theme");
  const look = { theme, icons: ICONS.unicode };
  const focus = createGalleryFocus(focused);
  const setup = await mount(inKit(<Gallery focus={focus} />, look), {
    width: 100,
    height: 40,
    ...rendererColours(look),
  });
  await step(setup);
  return { setup, theme, focus };
}

describe("every widget in every theme", () => {
  for (const [index, theme] of THEMES.entries()) {
    for (const widget of WIDGETS) {
      test(`in the ${theme.name} theme with the ${widget} focused, every cell is a theme colour`, async () => {
        const { setup } = await mountGallery(index, widget);
        // An open select draws its list over the widgets below it.
        if (widget === "select") await step(setup, () => setup.mockInput.pressEnter());
        await step(setup, () => setup.mockInput.pressArrow("down"));
        expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
      });
    }
  }
});

describe("escape sequences in stored content", () => {
  test("a title with an OSC 52 sequence and a colour sequence draws as plain characters", async () => {
    const { setup } = await mountGallery(0, "list");
    const frame = setup.captureCharFrame();
    expect(HOSTILE_TITLE).toContain(OSC_52);
    expect(lineWith(frame, "ClipboardRed list")).toContain("┌─ClipboardRed list─");
    expect(lineWith(frame, "Clipboard write")).toContain("Clipboard write in red, stripped");
    expect(frame).not.toContain("\x1b");
    expect(frame).not.toContain("52;c");
  });

  test("Text and Span strip them from every string child", async () => {
    const setup = await mount(
      inKit(
        <box flexDirection="column">
          <Text>
            {`a${OSC_52}b`}
            <Span>{[`c${RED}d`, RESET]}</Span>
            {7}
          </Text>
          <Line>{["e", OSC_52, "f\nnext"]}</Line>
        </box>,
      ),
    );
    const frame = setup.captureCharFrame();
    expect(frame).toContain("abcd7");
    expect(frame).toContain("ef next");
    expect(frame).not.toContain("\x1b");
  });

  test("Text strips them inside fragments and nested arrays too", async () => {
    const tags = [`t${OSC_52}1`, `t${RED}2`];
    const setup = await mount(
      inKit(
        <Text>
          {tags.length > 0 && <>{`[${OSC_52}frag]`}</>}
          {tags.map((tag) => (
            <Fragment key={tag}> {tag}</Fragment>
          ))}
          {[[`, deep${OSC_52}`, [` deeper${RED}`]], <Span key="s">{` span${RESET}`}</Span>]}
        </Text>,
      ),
    );
    const frame = setup.captureCharFrame();
    expect(frame).toContain("[frag] t1 t2, deep deeper span");
    expect(frame).not.toContain("\x1b");
    expect(frame).not.toContain("52;c");
  });

  test("Text refuses an element that is not a Span or a fragment", async () => {
    const restore = captureConsole(createLogger({ folder: freshHome(), front: "tui" }));
    const errors: unknown[] = [];
    try {
      await mount(
        inKit(
          <ErrorBoundary onError={(error) => errors.push(error)}>
            <Text>
              <box />
            </Text>
          </ErrorBoundary>,
        ),
      );
    } finally {
      restore();
    }
    expect(String(errors[0])).toContain("a Text takes only strings, numbers, Spans and fragments");
  });
});

describe("cutting", () => {
  test("a title too long for its box is cut at the end, not dropped", async () => {
    const setup = await mount(
      inKit(
        <box width={16} height={4}>
          <List
            title="A title that is far too long"
            items={["a"]}
            itemKey={(item) => item}
            cursor={undefined}
            onCursorChange={() => {}}
          />
        </box>,
      ),
    );
    expect(setup.captureCharFrame().split("\n")[0]).toBe(`┌─A title tha…─┐${" ".repeat(24)}`);
  });
  test("lines with `shrinkTo` give up their cells above it in one proportion; it never widens a width", async () => {
    const row = (width: number) => (
      <box flexDirection="row" width={width}>
        <Line width={10} shrinkTo={4}>
          {"a".repeat(12)}
        </Line>
        <Line grow minWidth={8} shrinkTo={4}>
          {"b".repeat(20)}
        </Line>
        <Line width={6}>cccccc</Line>
      </box>
    );
    const setup = await mount(
      inKit(
        <box flexDirection="column">
          {row(30)}
          {row(19)}
          {row(14)}
          <box flexDirection="row" width={20}>
            <Line width={3} shrinkTo={5}>
              dddddd
            </Line>
            <Line grow>eeee</Line>
          </box>
        </box>,
      ),
    );
    expect(lines(setup.captureCharFrame()).slice(0, 4)).toEqual([
      `aaaaaaaaa…${"b".repeat(13)}…cccccc`,
      "aaaaaa…bbbbb…cccccc",
      "aaa…bbb…cccccc",
      "dd…eeee",
    ]);
  });

  test("a line is cut again to its new width when the terminal is resized", async () => {
    const setup = await mount(
      inKit(
        <box flexDirection="row">
          <Line grow>{"0123456789".repeat(4)}</Line>
          <Line width={4} align="right">
            end
          </Line>
        </box>,
      ),
    );
    expect(setup.captureCharFrame().split("\n")[0]).toBe(`${"0123456789".repeat(3)}01234… end`);
    setup.resize(20, 10);
    expect((await step(setup)).split("\n")[0]).toBe("012345678901234… end");
  });
});

function TwoLists({ seen }: { seen: RowKey[] }) {
  const [focused, setFocused] = useState(0);
  return (
    <box flexDirection="row" height={6}>
      {[0, 1].map((n) => (
        <List
          key={n}
          items={["a", "b", "c"].map((item) => `${n}${item}`)}
          itemKey={(item) => item}
          cursor={undefined}
          onCursorChange={(key) => seen.push(key)}
          focused={focused === n}
          onFocusRequest={() => setFocused(n)}
        />
      ))}
    </box>
  );
}

describe("keys", () => {
  test("go to the focused widget only, and a click moves focus", async () => {
    const seen: RowKey[] = [];
    const setup = await mount(inKit(<TwoLists seen={seen} />));
    await step(setup);
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen).toEqual(["0b"]);
    await step(setup, () => setup.mockMouse.click(25, 0));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen).toEqual(["0b", "1a", "1b"]);
  });

  for (const width of [80, 120]) {
    test(`at ${width} columns, the footer shows the focused list's moves as one hint, then the global keys`, async () => {
      const { setup } = await mountApp(mount, {
        renderer: { width, height: 12 },
        children: (
          <box height={4}>
            <List
              items={["a"]}
              itemKey={(item) => item}
              cursor={undefined}
              onCursorChange={() => {}}
              focused
            />
          </box>
        ),
      });
      expect(footerOf(await step(setup))).toBe(
        "↑↓ Move  ? Help  ctrl+k Commands  q Quit  ctrl+r Refresh  , Settings",
      );
    });

    test(`at ${width} columns, the footer shows the focused tree's moves, open and close included, as one hint`, async () => {
      const { setup } = await mountApp(mount, {
        renderer: { width, height: 12 },
        children: (
          <box height={4}>
            <Tree
              nodes={[
                { key: "a", depth: 0, label: "a" },
                { key: "b", depth: 1, label: "b" },
              ]}
              open={new Set()}
              onOpenChange={() => {}}
              cursor={undefined}
              onCursorChange={() => {}}
              focused
            />
          </box>
        ),
      });
      expect(footerOf(await step(setup))).toBe(
        "↑↓←→ Move  ? Help  ctrl+k Commands  q Quit  ctrl+r Refresh  , Settings",
      );
    });
  }

  test("a widget whose screen is not on top takes no keys", async () => {
    const seen: RowKey[] = [];
    const covered: ReactiveMatcher = { get: () => false, subscribe: () => () => {} };
    const setup = await mount(
      inKit(
        <box height={4}>
          <List
            items={["a", "b"]}
            itemKey={(item) => item}
            cursor={undefined}
            onCursorChange={(key) => seen.push(key)}
            focused
            active={covered}
          />
        </box>,
      ),
    );
    await step(setup);
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen).toEqual([]);
  });

  test("a rebound row key moves the cursor, and its default no longer does", async () => {
    const seen: RowKey[] = [];
    const { setup } = await mountApp(mount, {
      settings: { keyBindings: { "rows.down": ["j"] } },
      children: (
        <box height={4}>
          <List
            items={["a", "b", "c"]}
            itemKey={(item) => item}
            cursor={undefined}
            onCursorChange={(key) => seen.push(key)}
            focused
          />
        </box>
      ),
    });
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressKey("j"));
    expect(seen).toEqual(["b"]);
  });
});

function Scrolled({ calls }: { calls: string[] }) {
  const [label, setLabel] = useState("first");
  const bar = useRef<ScrollBarRenderable | null>(null);
  return (
    <box flexDirection="row" height={10}>
      <box width={10} onMouseDown={() => setLabel("second")} />
      <ScrollBar
        bar={bar}
        size={100}
        position={0}
        onScroll={(position) => calls.push(`${label}:${Math.round(position)}`)}
      />
    </box>
  );
}

test("the scrollbar calls the latest handler, though OpenTUI keeps the first it was given", async () => {
  const calls: string[] = [];
  const setup = await mount(inKit(<Scrolled calls={calls} />));
  await step(setup, () => setup.mockMouse.click(2, 2));
  await step(setup, () => setup.mockMouse.click(10, 8));
  expect(calls.length).toBeGreaterThan(0);
  expect(calls.every((call) => call.startsWith("second:"))).toBe(true);
});
