import { describe, expect, test } from "bun:test";
import { useState } from "react";
import { Checkbox } from "../../../src/tui/widgets/checkbox.tsx";
import { mountPerTest, step } from "../render.ts";
import { columnOf, inKit, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

interface Seen {
  changes: boolean[];
  focusRequests: number;
}

function CheckboxUnderTest(props: { seen: Seen; focused?: boolean }) {
  const { seen } = props;
  const [checked, setChecked] = useState(false);
  return (
    <box flexDirection="column">
      <Checkbox
        label="Send mail"
        checked={checked}
        onChange={(next) => {
          seen.changes.push(next);
          setChecked(next);
        }}
        focused={props.focused ?? true}
        onFocusRequest={() => {
          seen.focusRequests++;
        }}
      />
    </box>
  );
}

async function mountCheckbox(focused = true) {
  const seen: Seen = { changes: [], focusRequests: 0 };
  const setup = await mount(inKit(<CheckboxUnderTest seen={seen} focused={focused} />));
  await step(setup);
  return { setup, seen };
}

describe("a checkbox", () => {
  test("draws its mark and label", async () => {
    const { setup } = await mountCheckbox();
    expect(lineWith(setup.captureCharFrame(), "Send mail")).toBe("□ Send mail");
  });

  test("space toggles it", async () => {
    const { setup, seen } = await mountCheckbox();
    const frame = await step(setup, () => setup.mockInput.pressKey(" "));
    expect(lineWith(frame, "Send mail")).toBe("▣ Send mail");
    await step(setup, () => setup.mockInput.pressKey(" "));
    expect(seen.changes).toEqual([true, false]);
  });

  test("enter toggles it", async () => {
    const { setup, seen } = await mountCheckbox();
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.changes).toEqual([true]);
  });

  test("a click toggles it and asks for focus", async () => {
    const { setup, seen } = await mountCheckbox(false);
    const frame = setup.captureCharFrame();
    await step(setup, () =>
      setup.mockMouse.click(columnOf(lineWith(frame, "Send"), "Send"), rowOf(frame, "Send")),
    );
    expect(seen).toEqual({ changes: [true], focusRequests: 1 });
  });

  test("without focus, its keys do nothing", async () => {
    const { setup, seen } = await mountCheckbox(false);
    await step(setup, () => setup.mockInput.pressKey(" "));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.changes).toEqual([]);
  });
});
