import { expect, test } from "bun:test";
import type { KeyEvent } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { act } from "react";
import { renderersPerTest, step } from "./harness.ts";

const mount = renderersPerTest();

function KeyLog({ seen }: { seen: string[] }) {
  useKeyboard((key: KeyEvent) => seen.push(`${key.ctrl ? "ctrl+" : ""}${key.name}`));
  return <input focused value="unsaved" />;
}

test("testRender turns exitOnCtrlC on by default: ctrl+c destroys the renderer", async () => {
  const seen: string[] = [];
  const setup = await mount(<KeyLog seen={seen} />);
  await act(async () => setup.mockInput.pressCtrlC());
  await Bun.sleep(10);
  expect(setup.renderer.isDestroyed).toBe(true);
  // The app's own listener still hears the key before the renderer goes.
  expect(seen).toEqual(["ctrl+c"]);
});

test("with exitOnCtrlC off, ctrl+c is an ordinary key and the renderer stays", async () => {
  const seen: string[] = [];
  const setup = await mount(<KeyLog seen={seen} />, { exitOnCtrlC: false });
  await step(setup, () => setup.mockInput.pressCtrlC());
  await Bun.sleep(10);
  expect(setup.renderer.isDestroyed).toBe(false);
  expect(seen).toEqual(["ctrl+c"]);
  expect(setup.captureCharFrame()).toContain("unsaved");
});
