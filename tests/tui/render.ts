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
import { type AppClipboard, appClipboard } from "../../src/tui/editing/clipboard.ts";
import { createLookStore, type Look, LookProvider } from "../../src/tui/theme.tsx";

export const DARK_LOOK: Look = { theme: DARK, icons: ICONS.unicode };

/** The node inside a fixed look, as a themed component needs. */
export function withLook(node: ReactNode, look: Look = DARK_LOOK): ReactNode {
  const store = createLookStore(look, { setBackgroundColor() {} });
  return createElement(LookProvider, { store }, node);
}

export interface MemoryClipboard {
  clipboard: ClipboardService;
  /** The app's clipboard over the same host and terminal, as a command context holds it. */
  appClipboard: AppClipboard;
  /** What the fake host clipboard holds. */
  hostText(): string | null;
  /** Puts text on the fake host clipboard, as another program's copy would. */
  setHostText(text: string): void;
  /** How many times the fake host clipboard was read. */
  hostReads(): number;
  /** Holds every host read until the returned function is called. */
  holdReads(): () => void;
  /** What was sent to the fake terminal, as OSC 52 would be. */
  terminalWrites: string[];
}

export interface MemoryClipboardOptions {
  /** The terminal adapter reports a remote session. */
  readonly remote?: boolean;
  /** Every host read and write fails, and the terminal write fails too. */
  readonly failing?: boolean;
}

/** `createClipboard()` over a host and a terminal that only remember what they were given. */
export function memoryClipboard(options: MemoryClipboardOptions = {}): MemoryClipboard {
  const { remote = false, failing = false } = options;
  const encoder = new TextEncoder();
  const failure = { status: "failed", error: new Error("the fake clipboard fails") } as const;
  let stored: string | null = null;
  let reads = 0;
  let held: Promise<void> | undefined;
  const terminalWrites: string[] = [];
  const host: HostClipboardService = {
    maxWriteBytes: 1 << 20,
    async read(): Promise<ClipboardReadResult> {
      reads++;
      await held;
      if (failing) return failure;
      if (stored === null) return { status: "empty" };
      return {
        status: "read",
        representation: { mimeType: "text/plain", bytes: encoder.encode(stored) },
      };
    },
    async writeText(text) {
      if (failing) return failure;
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
      if (failing) return { status: "local-failure", capability: "supported" };
      terminalWrites.push(text);
      return { status: "attempted", capability: "supported" };
    },
    clear() {
      return { status: "attempted", capability: "supported" };
    },
  };
  const clipboard = createClipboard({ host, terminal });
  return {
    clipboard,
    appClipboard: appClipboard(terminal, () => clipboard),
    hostText: () => stored,
    setHostText: (text) => {
      stored = text;
    },
    hostReads: () => reads,
    holdReads() {
      let release = () => {};
      held = new Promise((resolve) => {
        release = () => {
          held = undefined;
          resolve();
        };
      });
      return release;
    },
    terminalWrites,
  };
}

export interface Mounted extends TestRendererSetup, MemoryClipboard {}

/**
 * Call at the top of a test file. Mounts with `exitOnCtrlC` and `autoFocus` off, as the app runs,
 * and an in-memory clipboard; every renderer mounted in a test is disposed after it.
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
    const setup = await testRender(node, {
      width: 40,
      height: 10,
      exitOnCtrlC: false,
      autoFocus: false,
      ...options,
    });
    open.push(setup);
    const mounted = { ...setup, ...memoryClipboard(), renderOnce: () => drawInAct(setup) };
    await mounted.renderOnce();
    return mounted;
  };
}

/**
 * Draws a frame inside act(): laying out a frame runs OpenTUI's size and scroll hooks and keymap
 * notices, which set React state, and a pending service call may settle meanwhile.
 */
async function drawInAct(setup: TestRendererSetup): Promise<void> {
  await act(async () => {
    await setup.renderOnce();
  });
}

/**
 * Runs a state change or an input event inside act(), then draws a frame. The frame gets an act()
 * of its own: updates queued inside one act() are applied only when it ends, so a frame drawn in
 * the first would not show the change.
 */
export async function step(setup: TestRendererSetup, run: () => unknown = () => {}) {
  await act(async () => {
    await run();
  });
  await drawInAct(setup);
  return setup.captureCharFrame();
}

/**
 * Turns the wheel `times` times at a cell (0-based), all in one terminal write, as a fast flick
 * can arrive: every event is handled before the next render.
 */
export function wheelBurst(
  setup: TestRendererSetup,
  x: number,
  y: number,
  direction: "up" | "down",
  times: number,
): Promise<string> {
  const button = direction === "up" ? 64 : 65;
  const event = `\x1b[<${button};${x + 1};${y + 1}M`;
  return step(setup, () => {
    setup.renderer.stdin.emit("data", Buffer.from(event.repeat(times)));
  });
}
