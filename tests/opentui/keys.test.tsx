import { describe, expect, test } from "bun:test";
import type { KeyEvent } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import { useKeyboard } from "@opentui/react";
import { useState } from "react";
import { renderersPerTest, type Setup, sleep, step } from "./harness.ts";

const mount = renderersPerTest();

type Seen = { who: string; key: string; prevented: boolean; inputValue: string };

function inputValue(setup: Setup): string {
  const editor = setup.renderer.currentFocusedEditor;
  return editor === null ? "" : editor.plainText;
}

type ListenerProps = { seen: Seen[]; getValue: () => string; onKey?: (key: KeyEvent) => void };

function Listener({ who, seen, getValue, onKey }: ListenerProps & { who: string }) {
  useKeyboard((key) => {
    seen.push({ who, key: key.name, prevented: key.defaultPrevented, inputValue: getValue() });
    onKey?.(key);
  });
  return null;
}

function ListenerApp({
  seen,
  getValue,
  onFirst,
}: ListenerProps & { onFirst: (key: KeyEvent) => void }) {
  const [value, setValue] = useState("");
  return (
    <box>
      <Listener who="first" seen={seen} getValue={getValue} onKey={onFirst} />
      <Listener who="second" seen={seen} getValue={getValue} />
      <input focused value={value} onInput={setValue} />
      <text content={`value=${value}`} />
    </box>
  );
}

describe("global key listeners and a focused input", () => {
  test("both listeners see a key typed into the input, before the input does", async () => {
    const seen: Seen[] = [];
    let setup: Setup | undefined;
    setup = await mount(
      <ListenerApp
        seen={seen}
        getValue={() => (setup ? inputValue(setup) : "")}
        onFirst={() => {}}
      />,
    );
    const ready = setup;
    const frame = await step(ready, () => ready.mockInput.pressKey("q"));
    expect(seen).toEqual([
      { who: "first", key: "q", prevented: false, inputValue: "" },
      { who: "second", key: "q", prevented: false, inputValue: "" },
    ]);
    expect(frame).toContain("value=q");
  });

  test("preventDefault in the first listener stops the input but not the second listener", async () => {
    const seen: Seen[] = [];
    const setup = await mount(
      <ListenerApp seen={seen} getValue={() => ""} onFirst={(key) => key.preventDefault()} />,
    );
    const frame = await step(setup, () => setup.mockInput.pressKey("x"));
    expect(seen.map(({ who, prevented }) => ({ who, prevented }))).toEqual([
      { who: "first", prevented: false },
      { who: "second", prevented: true },
    ]);
    expect(frame).toMatch(/value=\s*$/m);
  });

  test("stopPropagation in the first listener skips the second listener and the input", async () => {
    const seen: Seen[] = [];
    const setup = await mount(
      <ListenerApp seen={seen} getValue={() => ""} onFirst={(key) => key.stopPropagation()} />,
    );
    const frame = await step(setup, () => setup.mockInput.pressKey("x"));
    expect(seen.map(({ who }) => who)).toEqual(["first"]);
    expect(frame).toMatch(/value=\s*$/m);
  });

  test("a listener added with prependListener runs before the useKeyboard listeners", async () => {
    const seen: Seen[] = [];
    const setup = await mount(<ListenerApp seen={seen} getValue={() => ""} onFirst={() => {}} />);
    setup.renderer.keyInput.prependListener("keypress", (key: KeyEvent) => {
      seen.push({
        who: "prepended",
        key: key.name,
        prevented: key.defaultPrevented,
        inputValue: "",
      });
    });
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(seen.map(({ who }) => who)).toEqual(["prepended", "first", "second"]);
  });
});

function ViewSwitch({ outside, results }: { outside: { view: string }; results: string[] }) {
  const [view, setView] = useState("board");
  useKeyboard((key) => {
    if (key.name === "2") {
      setView("docs");
      outside.view = "docs";
    }
    if (key.name === "n") results.push(`react=${view}`, `outside=${outside.view}`);
  });
  return <text content={`view=${view}`} />;
}

describe("key presses before a React commit", () => {
  test("the second handler sees the old React state, and an outside store sees the change", async () => {
    const outside = { view: "board" };
    const results: string[] = [];
    const setup = await mount(<ViewSwitch outside={outside} results={results} />);
    const frame = await step(setup, () => {
      setup.mockInput.pressKey("2");
      setup.mockInput.pressKey("n");
    });
    expect(results).toEqual(["react=board", "outside=docs"]);
    expect(frame).toContain("view=docs");
  });
});

type Stroke = { name: string; ctrl: boolean; meta: boolean; shift: boolean; super: boolean };

async function strokes(
  kittyKeyboard: boolean,
  press: (setup: Setup) => void,
): Promise<{ strokes: Stroke[]; raw: string[] }> {
  const setup = await mount(<box />, { kittyKeyboard });
  const seen: KeyEvent[] = [];
  setup.renderer.keyInput.on("keypress", (key: KeyEvent) => seen.push(key));
  await step(setup, () => press(setup));
  return {
    strokes: seen.map((key) => ({
      name: key.name,
      ctrl: key.ctrl,
      meta: key.meta,
      shift: key.shift,
      super: key.super === true,
    })),
    raw: seen.map((key) => key.raw),
  };
}

function pressCommandKeys(setup: Setup): void {
  setup.mockInput.pressKey("r", { super: true });
  setup.mockInput.pressKey("r", { ctrl: true });
  setup.mockInput.pressKey("c", { super: true });
  setup.mockInput.pressArrow("left", { super: true });
  setup.mockInput.pressArrow("left", { meta: true });
}

const s = (name: string, mods: Partial<Omit<Stroke, "name">> = {}): Stroke => ({
  name,
  ctrl: false,
  meta: false,
  shift: false,
  super: false,
  ...mods,
});

describe("the super modifier", () => {
  test("with the Kitty keyboard protocol, super arrives on letters and arrows", async () => {
    const result = await strokes(true, pressCommandKeys);
    expect(result.strokes).toEqual([
      s("r", { super: true }),
      s("r", { ctrl: true }),
      s("c", { super: true }),
      s("left", { super: true }),
      s("left", { meta: true }),
    ]);
    expect(result.raw[0]).toBe("\x1b[114;9u");
  });

  test("without it, super on a letter is lost and the bare letter arrives", async () => {
    const result = await strokes(false, pressCommandKeys);
    expect(result.strokes).toEqual([
      s("r"),
      s("r", { ctrl: true }),
      s("c"),
      s("left", { super: true }),
      s("left", { meta: true }),
    ]);
    expect(result.raw).toEqual(["r", "\x12", "c", "\x1b[1;9D", "\x1b[1;3D"]);
  });
});

function waitForKey(setup: Setup, name: string): Promise<number> {
  return new Promise((resolve) => {
    const listener = (key: KeyEvent) => {
      if (key.name !== name) return;
      setup.renderer.keyInput.off("keypress", listener);
      resolve(performance.now());
    };
    setup.renderer.keyInput.on("keypress", listener);
  });
}

describe("a lone escape", () => {
  test("arrives after the parser's timeout", async () => {
    const setup = await mount(<box />);
    const delays: number[] = [];
    for (let i = 0; i < 20; i++) {
      const arrived = waitForKey(setup, "escape");
      const sent = performance.now();
      setup.mockInput.pressEscape();
      delays.push((await arrived) - sent);
    }
    delays.sort((a, b) => a - b);
    const median = delays[Math.floor(delays.length / 2)] ?? 0;
    console.error(
      `lone escape delay over 20 presses: median ${median.toFixed(1)} ms, min ${delays[0]?.toFixed(1)} ms, max ${delays.at(-1)?.toFixed(1)} ms`,
    );
    expect(delays[0]).toBeGreaterThan(5);
    expect(median).toBeLessThan(500);
  });

  test("with a manual clock it arrives when the clock passes 20 ms", async () => {
    const clock = new ManualClock();
    const setup = await mount(<box />, { clock });
    let escapes = 0;
    setup.renderer.keyInput.on("keypress", (key: KeyEvent) => {
      if (key.name === "escape") escapes++;
    });
    setup.mockInput.pressEscape();
    await sleep(30);
    expect(escapes).toBe(0);
    clock.advance(19);
    await sleep(1);
    expect(escapes).toBe(0);
    clock.advance(1);
    await sleep(1);
    expect(escapes).toBe(1);
  });

  test("an escape followed at once by a letter arrives as meta and the letter", async () => {
    const result = await strokes(false, (setup) => {
      setup.mockInput.pressEscape();
      setup.mockInput.pressKey("q");
    });
    expect(result.strokes).toEqual([s("q", { meta: true })]);
  });
});
