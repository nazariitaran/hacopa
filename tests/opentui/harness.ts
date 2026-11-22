import { afterEach } from "bun:test";
import type { TestRendererOptions, TestRendererSetup } from "@opentui/core/testing";
import { testRender } from "@opentui/react/test-utils";
import { act, type ReactNode } from "react";

export type Setup = TestRendererSetup;

// Call at the top of a test file: every renderer mounted in a test is disposed after it.
export function useRenderers(): (node: ReactNode, options?: TestRendererOptions) => Promise<Setup> {
  const open: Setup[] = [];

  afterEach(async () => {
    const setups = open.splice(0);
    // The React root unmounts on the renderer's destroy event, which React reports unless it runs in act().
    await act(async () => {
      for (const setup of setups) await setup.dispose();
    });
  });

  return async (node, options = {}) => {
    const setup = await testRender(node, { width: 40, height: 10, ...options });
    open.push(setup);
    await setup.renderOnce();
    return setup;
  };
}

// Runs a state change or an input event inside act(), then draws a frame.
export async function step(setup: Setup, run: () => unknown = () => {}): Promise<string> {
  await act(async () => {
    await run();
  });
  await setup.renderOnce();
  return setup.captureCharFrame();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
