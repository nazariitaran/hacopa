import { afterEach } from "bun:test";
import {
  type ClipboardReadResult,
  type ClipboardService,
  createClipboard,
  type HostClipboardService,
  type TerminalClipboardAdapter,
} from "@opentui/core";
import type { TestRendererOptions, TestRendererSetup } from "@opentui/core/testing";
import { testRender } from "@opentui/react/test-utils";
import { act, createElement, type ReactNode } from "react";
import { ICONS } from "../../src/core/icons.ts";
import { DARK } from "../../src/core/themes/dark.ts";
import { createLookStore, type Look, LookProvider } from "../../src/tui/theme.tsx";

export const DARK_LOOK: Look = { theme: DARK, icons: ICONS.unicode };

/** The node inside a fixed look, as a themed component needs. */
export function withLook(node: ReactNode, look: Look = DARK_LOOK): ReactNode {
  const store = createLookStore(look, { setBackgroundColor() {} });
  return createElement(LookProvider, { store }, node);
}

export interface MemoryClipboard {
  clipboard: ClipboardService;
  /** What the fake host clipboard holds. */
  hostText(): string | null;
  /** What was sent to the fake terminal, as OSC 52 would be. */
  terminalWrites: string[];
}

/** `createClipboard()` over a host and a terminal that only remember what they were given. */
export function memoryClipboard(remote = false): MemoryClipboard {
  const encoder = new TextEncoder();
  let stored: string | null = null;
  const terminalWrites: string[] = [];
  const host: HostClipboardService = {
    maxWriteBytes: 1 << 20,
    async read(): Promise<ClipboardReadResult> {
      if (stored === null) return { status: "empty" };
      return {
        status: "read",
        representation: { mimeType: "text/plain", bytes: encoder.encode(stored) },
      };
    },
    async writeText(text) {
      stored = text;
      return { status: "written" };
    },
    async clear() {
      stored = null;
      return { status: "cleared" };
    },
    async dispose() {},
  };
  const terminal: TerminalClipboardAdapter = {
    remote,
    writeText(text) {
      terminalWrites.push(text);
      return { status: "attempted", capability: "supported" };
    },
    clear() {
      return { status: "attempted", capability: "supported" };
    },
  };
  return { clipboard: createClipboard({ host, terminal }), hostText: () => stored, terminalWrites };
}

export interface Mounted extends TestRendererSetup, MemoryClipboard {}

/**
 * Call at the top of a test file. Mounts with `exitOnCtrlC` off, as the app runs, and an in-memory
 * clipboard; every renderer mounted in a test is disposed after it.
 */
export function mountPerTest(): (
  node: ReactNode,
  options?: TestRendererOptions,
) => Promise<Mounted> {
  const open: TestRendererSetup[] = [];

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
    const setup = await testRender(node, { width: 40, height: 10, exitOnCtrlC: false, ...options });
    open.push(setup);
    await setup.renderOnce();
    return { ...setup, ...memoryClipboard() };
  };
}

/** Runs a state change or an input event inside act(), then draws a frame. */
export async function step(setup: TestRendererSetup, run: () => unknown = () => {}) {
  await act(async () => {
    await run();
  });
  await setup.renderOnce();
  return setup.captureCharFrame();
}
