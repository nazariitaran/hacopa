import { afterEach, describe, expect, test } from "bun:test";
import { CliRenderer } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import { LEAST_SPIN_MS, SaveMark } from "../../../src/tui/widgets/save-mark.tsx";
import { mountPerTest, step } from "../render.ts";
import { inKit, lines } from "./helpers.tsx";

const mount = mountPerTest();
const SPIN = /^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]$/;

// How many animation ticks are subscribed, so a test can see that a mark stops ticking.
let ticking = 0;
const subscribe = CliRenderer.prototype.onAnimationTick;
CliRenderer.prototype.onAnimationTick = function (...args) {
  ticking++;
  const stop = subscribe.apply(this, args);
  return () => {
    ticking--;
    stop();
  };
};
afterEach(() => {
  ticking = 0;
});

let finish: () => void = () => {};

function Under(props: { saving?: boolean }) {
  const [saving, setSaving] = useState(props.saving);
  finish = () => setSaving(false);
  return (
    <box width={12} height={1}>
      <SaveMark {...(saving === undefined ? {} : { saving })} />
    </box>
  );
}

async function mountMark(saving?: boolean) {
  const clock = new ManualClock();
  const setup = await mount(inKit(<Under {...(saving === undefined ? {} : { saving })} />), {
    clock,
    height: 3,
  });
  await step(setup);
  const shown = () => lines(setup.captureCharFrame())[0] ?? "";
  const advance = (ms: number) => step(setup, () => clock.advance(ms));
  return { setup, shown, advance };
}

describe("a save mark", () => {
  test("spins while saving, turning over frames, and shows no check before its least time", async () => {
    const { shown, advance } = await mountMark(true);
    const seen = new Set<string>();
    for (let tick = 0; tick < 6; tick++) {
      expect(shown()).toMatch(SPIN);
      seen.add(shown());
      await advance(100);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  test("a save that ends at once keeps spinning for its least time, then shows Saved and stops ticking", async () => {
    const { setup, shown, advance } = await mountMark(true);
    await advance(10);
    await step(setup, () => finish());
    await advance(LEAST_SPIN_MS / 2);
    expect(shown()).toMatch(SPIN);
    expect(ticking).toBe(1);
    for (let tick = 0; tick < 6; tick++) await advance(100);
    expect(shown()).toBe("✓ Saved");
    expect(ticking).toBe(0);
  });

  test("without a save it is blank and does not tick", async () => {
    const { shown } = await mountMark();
    expect(shown()).toBe("");
    expect(ticking).toBe(0);
  });
});
