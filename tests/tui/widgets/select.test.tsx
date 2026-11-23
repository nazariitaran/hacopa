import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import { Select } from "../../../src/tui/widgets/select.tsx";
import { Line } from "../../../src/tui/widgets/text.tsx";
import { mountPerTest, step } from "../render.ts";
import { columnOf, inKit, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const OPTIONS = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "monokai", label: "Monokai" },
];

interface Seen {
  values: string[];
  focusRequests: number;
}

let setFocus: (focused: boolean) => void = () => {};

function SelectUnderTest(props: { seen: Seen; focused: boolean }) {
  const { seen } = props;
  const [value, setValue] = useState("light");
  const [focused, setFocused] = useState(props.focused);
  setFocus = setFocused;
  return (
    <box flexDirection="column" width={20}>
      <Select
        options={OPTIONS}
        value={value}
        onChange={(next) => {
          seen.values.push(next);
          setValue(next);
        }}
        focused={focused}
        onFocusRequest={() => {
          seen.focusRequests++;
          setFocused(true);
        }}
      />
      <Line>below one</Line>
      <Line>below two</Line>
      <Line>below three</Line>
      <Line>{`value ${value}`}</Line>
    </box>
  );
}

async function mountSelect(focused = true) {
  const seen: Seen = { values: [], focusRequests: 0 };
  const clock = new ManualClock();
  const setup = await mount(inKit(<SelectUnderTest seen={seen} focused={focused} />), {
    clock,
    height: 8,
  });
  await step(setup);
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { setup, seen, pressEscape };
}

function shown(frame: string): string[] {
  return lines(frame).slice(0, 5);
}

describe("a select", () => {
  test("shows the chosen option, closed", async () => {
    const { setup } = await mountSelect();
    expect(shown(setup.captureCharFrame())).toEqual([
      "Light              ▾",
      "below one",
      "below two",
      "below three",
      "value light",
    ]);
  });

  test("enter opens the list over what is below, on the chosen option", async () => {
    const { setup } = await mountSelect();
    const frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(shown(frame)).toEqual([
      "Light              ▾",
      "  Dark",
      "› Light",
      "  Monokai",
      "value light",
    ]);
  });

  test("space opens it too", async () => {
    const { setup } = await mountSelect();
    const frame = await step(setup, () => setup.mockInput.pressKey(" "));
    expect(frame).toContain("Monokai");
  });

  test("the arrows move in the open list, and enter chooses and closes it", async () => {
    const { setup, seen } = await mountSelect();
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressArrow("down"));
    const frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.values).toEqual(["monokai"]);
    expect(shown(frame)).toEqual([
      "Monokai            ▾",
      "below one",
      "below two",
      "below three",
      "value monokai",
    ]);
  });

  test("escape closes the list and changes nothing", async () => {
    const { setup, seen, pressEscape } = await mountSelect();
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressArrow("up"));
    const frame = await pressEscape();
    expect(seen.values).toEqual([]);
    expect(lineWith(frame, "below one")).toBe("below one");
    expect(frame).toContain("value light");
  });

  test("a click opens it and asks for focus, and a click on an option chooses it", async () => {
    const { setup, seen } = await mountSelect(false);
    let frame = await step(setup, () => setup.mockMouse.click(2, 0));
    expect(seen.focusRequests).toBe(1);
    expect(frame).toContain("Monokai");
    frame = await step(setup);
    const row = rowOf(frame, "Dark");
    await step(setup, () => setup.mockMouse.click(columnOf(lineWith(frame, "Dark"), "Dark"), row));
    frame = await step(setup);
    expect(seen.values).toEqual(["dark"]);
    expect(frame).toContain("below one");
    expect(frame).toContain("value dark");
  });

  test("losing focus closes the list", async () => {
    const { setup } = await mountSelect();
    await step(setup, () => setup.mockInput.pressEnter());
    const frame = await step(setup, () => setFocus(false));
    expect(frame).toContain("below one");
    await step(setup, () => setFocus(true));
    expect(setup.captureCharFrame()).toContain("below one");
  });

  test("without focus, its keys do nothing", async () => {
    const { setup } = await mountSelect(false);
    const frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(frame).toContain("below one");
  });
});
