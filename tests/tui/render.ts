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

// Every test of a file shares one React, and two async act() calls that overlap leave its act
// scope open for good: no later mount in the file renders. A test that times out keeps running
// while the next ones do, so the harness runs its acts one after another, and a renderer takes no
// more of them once the test that mounted it has ended.
let testsEnded = 0;
let lastAct: Promise<unknown> = Promise.resolve();
const mounts = new WeakMap<object, { owner: number; draw: () => Promise<void> }>();

/** Shorter than bun's 5 s limit for a hook. */
const HUNG_ACT_MS = 3_000;

/** Starts an act when the one before it has ended. */
function inTurn(start: () => PromiseLike<void>): Promise<void> {
  // The chain alone calls then() on React's thenable, which is where React closes the act scope.
  const done = lastAct.then(start);
  lastAct = done.catch(() => {});
  return done;
}

function actFor(setup: TestRendererSetup, run: () => unknown): Promise<void> {
  return inTurn(() => {
    const owner = mounts.get(setup.renderer)?.owner;
    if (owner !== undefined && owner !== testsEnded) {
      throw new Error("the test that mounted this renderer has ended");
    }
    return act(async () => {
      await run();
    });
  });
}

/** An act that never ends would hold every later one, so after a while the next start afresh. */
async function dropHungAct(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hung = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), HUNG_ACT_MS);
  });
  if (await Promise.race([lastAct.then(() => false), hung])) lastAct = Promise.resolve();
  clearTimeout(timer);
}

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
    testsEnded++;
    await dropHungAct();
    for (const setup of open.splice(0)) {
      await inTurn(() => {
        // testRender clears React's act flag when a renderer is destroyed, so a second dispose would warn.
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        // The React root unmounts on the renderer's destroy event, which React reports unless it runs in act().
        return act(async () => {
          await setup.dispose();
        });
      });
    }
  });

  return async (node, options = {}) => {
    const owner = testsEnded;
    const setup = await testRender(node, {
      width: 40,
      height: 10,
      exitOnCtrlC: false,
      autoFocus: false,
      ...options,
    });
    open.push(setup);
    mounts.set(setup.renderer, { owner, draw: () => setup.renderOnce() });
    const mounted = { ...setup, ...memoryClipboard(), renderOnce: () => drawInAct(setup) };
    await mounted.renderOnce();
    return mounted;
  };
}

/**
 * Draws a frame inside act(): laying out a frame runs OpenTUI's size and scroll hooks and keymap
 * notices, which set React state, and a pending service call may settle meanwhile.
 */
function drawInAct(setup: TestRendererSetup): Promise<void> {
  // A mounted renderer's own renderOnce() comes back here, and an act inside an act never gets its turn.
  return actFor(setup, mounts.get(setup.renderer)?.draw ?? (() => setup.renderOnce()));
}

/**
 * Runs a state change or an input event inside act(), then draws a frame. The frame gets an act()
 * of its own: updates queued inside one act() are applied only when it ends, so a frame drawn in
 * the first would not show the change.
 */
export async function step(setup: TestRendererSetup, run: () => unknown = () => {}) {
  await actFor(setup, run);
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
