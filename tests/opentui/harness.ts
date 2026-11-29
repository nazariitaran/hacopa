import { afterAll, afterEach, beforeAll } from "bun:test";
import type { CliRenderer, RenderContext } from "@opentui/core";
import type { TestRendererOptions, TestRendererSetup } from "@opentui/core/testing";
import { extend, getComponentCatalogue, type RenderableConstructor } from "@opentui/react";
import { testRender } from "@opentui/react/test-utils";
import { act, type ReactNode } from "react";

export type Setup = TestRendererSetup;

// OpenTUI 0.9.9 types `CliRenderer.selectionBg` as `RGBA | undefined` but `RenderContext` as an
// optional `RGBA`, which `exactOptionalPropertyTypes` rejects; the renderer is a valid context.
export function contextOf(renderer: CliRenderer): RenderContext {
  return renderer as RenderContext;
}

// Call at the top of a test file: every renderer mounted in a test is disposed after it.
export function renderersPerTest(): (
  node: ReactNode,
  options?: TestRendererOptions,
) => Promise<Setup> {
  const open: Setup[] = [];

  afterEach(async () => {
    for (const setup of open.splice(0)) {
      // testRender clears React's act flag when a renderer is destroyed, so a second dispose would warn.
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      // The React root unmounts on the renderer's destroy event, which React reports unless it runs in act().
      await act(async () => {
        await setup.dispose();
      });
    }
  });

  return async (node, options = {}) => {
    const setup = await testRender(node, { width: 40, height: 10, ...options });
    open.push(setup);
    await setup.renderOnce();
    return setup;
  };
}

// The component catalogue is shared by every test file in a run, so a file removes what it registers.
export function extendForFile(components: Record<string, RenderableConstructor>): void {
  beforeAll(() => extend(components));
  afterAll(() => {
    const catalogue = getComponentCatalogue();
    for (const name of Object.keys(components)) Reflect.deleteProperty(catalogue, name);
  });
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
