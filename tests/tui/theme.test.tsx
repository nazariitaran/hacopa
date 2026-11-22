import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { type CapturedFrame, type CliRenderer, rgbToHex } from "@opentui/core";
import { DARK } from "../../src/core/themes/dark.ts";
import { LIGHT } from "../../src/core/themes/light.ts";
import { THEMES } from "../../src/core/themes/registry.ts";
import type { Theme } from "../../src/core/themes/tokens.ts";
import { createLogger } from "../../src/log/logger.ts";
import { setUserSetting } from "../../src/service/user-settings.ts";
import { RootFrame } from "../../src/tui/root-frame.tsx";
import { createAppStore } from "../../src/tui/state/app-state.ts";
import {
  createLookStore,
  type Look,
  LookProvider,
  type LookStore,
  rendererColours,
  startLook,
} from "../../src/tui/theme.tsx";
import { freshHome } from "../workspace.ts";
import { WithCommands } from "./commands/harness.tsx";
import { DARK_LOOK, type Mounted, mountPerTest, step } from "./render.ts";

const mount = mountPerTest();

/** The root frame over the top rows only, so the renderer's own background shows below it. */
function Frame({ store }: { store: LookStore }) {
  return (
    <LookProvider store={store}>
      <WithCommands>
        <box height={5} flexShrink={0}>
          <RootFrame />
        </box>
      </WithCommands>
    </LookProvider>
  );
}

/** Mounts the frame as `runTui` starts it: the renderer's colours and the look come from `look`. */
async function mountFrame(look: Look): Promise<{ setup: Mounted; store: LookStore }> {
  let renderer: CliRenderer | undefined;
  const store = createLookStore(look, {
    setBackgroundColor: (colour) => renderer?.setBackgroundColor(colour),
  });
  const setup = await mount(<Frame store={store} />, {
    width: 40,
    height: 10,
    ...rendererColours(look),
  });
  renderer = setup.renderer;
  return { setup, store };
}

interface Cell {
  readonly char: string;
  readonly fg: string;
  readonly bg: string;
}

function cells(frame: CapturedFrame): Cell[] {
  return frame.lines.flatMap((line) =>
    line.spans.flatMap((span) =>
      [...span.text].map((char) => ({ char, fg: rgbToHex(span.fg), bg: rgbToHex(span.bg) })),
    ),
  );
}

/** Every cell's background, and the colour of every cell that holds text, outside the theme. */
function strayColours(frame: CapturedFrame, theme: Theme): string[] {
  const colours = new Set(Object.values(theme.colours));
  const stray = new Set<string>();
  for (const { char, fg, bg } of cells(frame)) {
    if (!colours.has(bg)) stray.add(`bg ${bg}`);
    if (char.trim() !== "" && !colours.has(fg)) stray.add(`fg ${fg}`);
  }
  return [...stray];
}

function homeWith(theme: string) {
  const env = { HACOPA_HOME: freshHome() };
  setUserSetting(env, "theme", theme);
  return env;
}

function textColours(frame: CapturedFrame): Set<string> {
  return new Set(
    cells(frame)
      .filter((cell) => cell.char.trim() !== "")
      .map((cell) => cell.fg),
  );
}

describe("the first frame", () => {
  test("with the light theme set, the background is the light theme's", async () => {
    const { setup } = await mountFrame(startLook(homeWith("light")));
    const frame = setup.captureSpans();
    expect(new Set(cells(frame).map((cell) => cell.bg))).toEqual(
      new Set([LIGHT.colours.background]),
    );
    expect(textColours(frame)).toEqual(
      new Set([LIGHT.colours.mutedText, LIGHT.colours.accent, LIGHT.colours.border]),
    );
  });

  test("with no settings file, the background is the dark theme's", async () => {
    const { setup } = await mountFrame(startLook({ HACOPA_HOME: freshHome() }));
    expect(new Set(cells(setup.captureSpans()).map((cell) => cell.bg))).toEqual(
      new Set([DARK.colours.background]),
    );
  });

  for (const theme of THEMES) {
    test(`in the ${theme.name} theme, every text cell is drawn in a colour of the theme`, async () => {
      const { setup } = await mountFrame(startLook(homeWith(theme.name)));
      expect(setup.captureCharFrame()).toContain("q Quit  ctrl+r Refresh");
      expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
    });
  }
});

test("the cell walk catches text drawn in OpenTUI's default white", async () => {
  const setup = await mount(<text content="plain" />, rendererColours(DARK_LOOK));
  expect(strayColours(setup.captureSpans(), DARK)).toEqual(["fg #ffffff"]);
});

describe("a theme switch", () => {
  test("repaints the text and every background, the renderer's included, in the new theme", async () => {
    const env = homeWith("dark");
    const log = createLogger({ folder: mkdtempSync(join(env.HACOPA_HOME, "log-")), front: "tui" });
    const app = createAppStore({ log, env });
    const { setup, store } = await mountFrame(startLook(env));
    store.follow(app);
    expect(strayColours(setup.captureSpans(), DARK)).toEqual([]);

    setUserSetting(env, "theme", "light");
    await step(setup, () => app.actions.refresh());
    const frame = setup.captureSpans();
    expect(strayColours(frame, LIGHT)).toEqual([]);
    expect(new Set(cells(frame).map((cell) => cell.bg))).toEqual(
      new Set([LIGHT.colours.background]),
    );
    expect(textColours(frame)).toEqual(
      new Set([LIGHT.colours.mutedText, LIGHT.colours.accent, LIGHT.colours.border]),
    );
  });

  test("hands the renderer the new background only when the theme changes", () => {
    const backgrounds: string[] = [];
    const store = createLookStore(startLook({ HACOPA_HOME: freshHome() }), {
      setBackgroundColor: (colour) => backgrounds.push(String(colour)),
    });
    const env = homeWith("light");
    const log = createLogger({ folder: mkdtempSync(join(env.HACOPA_HOME, "log-")), front: "tui" });
    const app = createAppStore({ log, env });
    store.follow(app);
    app.actions.showNotice("not a theme change");
    expect(backgrounds).toEqual([LIGHT.colours.background]);
    expect(store.get().theme).toBe(LIGHT);
  });
});
