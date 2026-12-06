// Draws the app on OpenTUI's test renderer, as `runTui` wires it, and reads back its cells.
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import type { CapturedFrame } from "@opentui/core";
import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing";
import { createRoot } from "@opentui/react";
import type { Env } from "../../src/cli/io.ts";
import { createLogger } from "../../src/log/logger.ts";
import { AppProviders, createAppWiring } from "../../src/tui/app-wiring.tsx";
import { systemClipboard } from "../../src/tui/editing/clipboard.ts";
import { lookUpProject } from "../../src/tui/main.tsx";
import { RootFrame } from "../../src/tui/root-frame.tsx";
import { createAppSlot } from "../../src/tui/shell/app-slot.tsx";
import { type AppStore, createAppStore } from "../../src/tui/state/app-state.ts";
import { startLook } from "../../src/tui/theme.tsx";

export interface Session {
  readonly setup: TestRendererSetup;
  readonly app: AppStore;
  /** Lets React and the app's queued reads finish, then draws a frame. */
  settle(): Promise<void>;
  capture(): CapturedFrame;
  close(): Promise<void>;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The app over the project of `cwd`, in a terminal of the size given. */
export async function openSession(
  cwd: string,
  env: Env,
  size: { cols: number; rows: number },
): Promise<Session> {
  const project = lookUpProject({ cwd, env });
  if (project === null) throw new Error(`no project in ${cwd}`);
  const log = createLogger({ folder: mkdtempSync(join(cwd, "log-")), front: "tui" });
  const setup = await createTestRenderer({ width: size.cols, height: size.rows });
  const slot = createAppSlot();
  const wiring = createAppWiring({
    renderer: setup.renderer,
    env,
    log,
    slot,
    look: startLook(env),
    clipboard: systemClipboard(setup.renderer),
    quit: () => {},
    setBackgroundColor() {},
  });
  const root = createRoot(setup.renderer);
  root.render(
    <AppProviders wiring={wiring} slot={slot} family="mac">
      <RootFrame />
    </AppProviders>,
  );
  const app = createAppStore({ log, env, cwd });
  if (!(await app.actions.open(project))) throw new Error("the project did not open");
  wiring.attach(app);

  async function settle() {
    for (let round = 0; round < 6; round++) {
      await pause(30);
      await setup.renderOnce();
    }
  }

  await settle();
  return {
    setup,
    app,
    settle,
    capture: () => setup.captureSpans(),
    async close() {
      root.unmount();
      await setup.dispose();
      await app.getState().project?.handle.close();
    },
  };
}
