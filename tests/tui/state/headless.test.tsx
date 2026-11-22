import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { useKeyboard } from "@opentui/react";
import { useSyncExternalStore } from "react";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, loadedApp } from "./helpers.ts";

const mount = mountPerTest();
afterEach(closeHandles);

function useApp(app: AppStore) {
  return useSyncExternalStore(app.subscribe, app.getState);
}

/** `d` opens Docs; `n` records what the top screen is, as a command reads it. */
function Keys({ app, seen }: { app: AppStore; seen: string[] }) {
  const state = useApp(app);
  useKeyboard((key) => {
    if (key.name === "d") app.actions.pushScreen("docs");
    if (key.name === "n") {
      seen.push(`closure=${state.screens.at(-1)?.kind ?? "none"}`);
      seen.push(`state=${app.getState().screens.at(-1)?.kind ?? "none"}`);
    }
  });
  return <text content={`top=${state.screens.at(-1)?.kind ?? "none"}`} />;
}

function TicketCount({ app }: { app: AppStore }) {
  const state = useApp(app);
  return <text content={`tickets=${state.project?.tickets.length ?? 0}`} />;
}

const MAIN = join(import.meta.dir, "../../../src/main.ts");

/** Runs `hacopa ticket create` in a process of its own, in the project's data folder. */
async function createTicketInOtherProcess(loaded: LoadedApp, title: string): Promise<void> {
  const args = ["ticket", "create", "--title", title, "--project", loaded.fixture.name];
  const child = Bun.spawn([process.execPath, MAIN, ...args], {
    env: { ...process.env, ...loaded.fixture.env },
    stdout: "pipe",
    stderr: "pipe",
  });
  if ((await child.exited) !== 0) {
    throw new Error(`the other process failed: ${await new Response(child.stderr).text()}`);
  }
}

describe("key handlers", () => {
  test("two presses with no render between them: the second handler sees the first one's change", async () => {
    const { app } = await loadedApp();
    const seen: string[] = [];
    const setup = await mount(<Keys app={app} seen={seen} />);
    const frame = await step(setup, () => {
      setup.mockInput.pressKey("d");
      setup.mockInput.pressKey("n");
    });
    expect(seen).toEqual(["closure=none", "state=docs"]);
    expect(frame).toContain("top=docs");
  });
});

describe("refresh", () => {
  test("a ticket another process creates shows only after the refresh action", async () => {
    const loaded = await loadedApp(3);
    const { app } = loaded;
    const setup = await mount(<TicketCount app={app} />);
    expect(setup.captureCharFrame()).toContain("tickets=3");

    await createTicketInOtherProcess(loaded, "From elsewhere");
    expect(await step(setup)).toContain("tickets=3");
    expect(app.getState().project?.tickets).toHaveLength(3);

    const frame = await step(setup, () => app.actions.refresh());
    expect(app.getState().project?.tickets).toHaveLength(4);
    expect(app.getState().project?.tickets.at(-1)?.title).toBe("From elsewhere");
    expect(frame).toContain("tickets=4");
  });
});
