import { expect, test } from "bun:test";
import { BoxRenderable } from "@opentui/core";
import { act, useState } from "react";
import { contextOf, renderersPerTest } from "./harness.ts";

const mount = renderersPerTest();

test("a box cannot listen for layout-changed", async () => {
  const setup = await mount(<box />);
  const box = new BoxRenderable(contextOf(setup.renderer), { height: 1 });
  setup.renderer.root.add(box);
  expect(() => box.on("layout-changed", () => {})).toThrow(
    "Native scene does not support layout-changed hooks",
  );
});

let moveDown: (rows: number) => void = () => {};

/** A one-row box under `gap` rows, which reports its row each time renderBefore runs. */
function Moving(props: { seen: number[] }) {
  const [gap, setGap] = useState(2);
  moveDown = setGap;
  return (
    <box flexDirection="column">
      <box height={gap} flexShrink={0} />
      <box
        height={1}
        flexShrink={0}
        renderBefore={function (this: BoxRenderable) {
          props.seen.push(this.y);
        }}
      />
    </box>
  );
}

test("renderBefore runs on every frame drawn, after that frame's layout", async () => {
  const seen: number[] = [];
  const setup = await mount(<Moving seen={seen} />);
  const before = seen.length;
  await setup.renderOnce();
  await setup.renderOnce();
  expect(seen.length).toBe(before + 2);
  await act(async () => moveDown(5));
  await setup.renderOnce();
  expect(seen.at(-1)).toBe(5);
});
