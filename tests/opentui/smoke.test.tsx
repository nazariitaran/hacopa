import { afterEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  // The React root unmounts on the renderer's destroy event, which React reports unless it runs in act().
  await act(async () => {
    await dispose?.();
  });
  dispose = undefined;
});

test("draws a frame headlessly", async () => {
  const setup = await testRender(
    <box border title="hacopa">
      <text content="hello" />
    </box>,
    { width: 20, height: 4 },
  );
  dispose = setup.dispose;
  await setup.renderOnce();

  const lines = setup.captureCharFrame().split("\n");
  expect(lines[0]).toContain("hacopa");
  expect(lines[1]).toContain("hello");
});
