import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type CapturedFrame, type CliRenderer, rgbToHex } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { type ReactNode, useMemo } from "react";
import { COMMANDS } from "../../src/cli/commands/index.ts";
import { CATPPUCCIN_LATTE } from "../../src/core/themes/catppuccin-latte.ts";
import { DARK } from "../../src/core/themes/dark.ts";
import { GITHUB_DARK } from "../../src/core/themes/github-dark.ts";
import { HACOPA } from "../../src/core/themes/hacopa.ts";
import { LIGHT } from "../../src/core/themes/light.ts";
import { MONOKAI } from "../../src/core/themes/monokai.ts";
import { THEMES } from "../../src/core/themes/registry.ts";
import type { ColourToken, Theme } from "../../src/core/themes/tokens.ts";
import { createLogger } from "../../src/log/logger.ts";
import { setProjectSetting } from "../../src/service/project-settings.ts";
import { setUserSetting } from "../../src/service/user-settings.ts";
import { settingsPath } from "../../src/store/paths.ts";
import { AppProviders, type AppWiring, createAppWiring } from "../../src/tui/app-wiring.tsx";
import { RootFrame } from "../../src/tui/root-frame.tsx";
import { type AppSlot, createAppSlot } from "../../src/tui/shell/app-slot.tsx";
import { type AppStore, createAppStore } from "../../src/tui/state/app-state.ts";
import {
  createLookStore,
  type Look,
  type LookStore,
  rendererColours,
  startLook,
} from "../../src/tui/theme.tsx";
import { List } from "../../src/tui/widgets/list.tsx";
import { run as runCli } from "../cli/harness.ts";
import { freshHome } from "../workspace.ts";
import { CURSOR } from "./frame.ts";
import { DARK_LOOK, type Mounted, memoryClipboard, mountPerTest, step } from "./render.ts";
import { closeHandles, loadedApp } from "./state/helpers.ts";
import { columnOf, lines, lineWith, rowOf } from "./widgets/helpers.tsx";

const mount = mountPerTest();

interface FrameProps {
  build: (renderer: CliRenderer) => AppWiring;
  slot: AppSlot;
  children?: ReactNode;
}

/** The root frame over the top rows only, so the renderer's own background shows below it. */
function Frame({ build, slot, children }: FrameProps) {
  const renderer = useRenderer();
  const wiring = useMemo(() => build(renderer), [build, renderer]);
  return (
    <AppProviders wiring={wiring} slot={slot} family="mac">
      <box height={4} flexShrink={0}>
        <RootFrame />
      </box>
      {children}
    </AppProviders>
  );
}

/** Mounts the frame as `runTui` starts it: the renderer's colours and the look come from `look`. */
async function mountFrame(
  look: Look,
  options: { app?: AppStore; children?: ReactNode; width?: number } = {},
): Promise<{ setup: Mounted; store: LookStore }> {
  const home = freshHome();
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const slot = createAppSlot(options.app);
  let wiring: AppWiring | undefined;
  const build = (renderer: CliRenderer) => {
    wiring = createAppWiring({
      renderer,
      env: { HACOPA_HOME: home },
      log,
      slot,
      look,
      clipboard: memoryClipboard().appClipboard,
      quit: () => {},
    });
    return wiring;
  };
  const setup = await mount(
    <Frame build={build} slot={slot}>
      {options.children}
    </Frame>,
    {
      width: options.width ?? 40,
      height: 10,
      ...rendererColours(look),
    },
  );
  if (wiring === undefined) throw new Error("the frame did not render");
  const { app } = options;
  if (app !== undefined) {
    const active = wiring;
    await step(setup, () => active.attach(app));
  }
  return { setup, store: wiring.looks };
}

/** A focused list with a title and a cursor, so the frame shows the focus and selection colours. */
function FocusedList() {
  return (
    <box height={4} flexShrink={0}>
      <List
        title="Tickets"
        items={["one", "two"]}
        itemKey={(item) => item}
        label={(item) => item}
        cursor="one"
        onCursorChange={() => {}}
        focused
      />
    </box>
  );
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

/** The cell at a row and column; every glyph in these frames is one code point and one cell. */
function cellAt(frame: CapturedFrame, row: number, column: number): Cell {
  const line = frame.lines[row];
  const cell = line?.spans.flatMap((span) =>
    [...span.text].map((char) => ({ char, fg: rgbToHex(span.fg), bg: rgbToHex(span.bg) })),
  )[column];
  if (cell === undefined) throw new Error(`no cell at ${row}, ${column}`);
  return cell;
}

/** The cell that starts the first `text` drawn, at or below row `from`. */
function cellOf(setup: Mounted, text: string, from = 0): Cell {
  const all = lines(setup.captureCharFrame());
  const row = all.findIndex((line, at) => at >= from && line.includes(text));
  return cellAt(setup.captureSpans(), row, columnOf(all[row] ?? "", text));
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

function backgrounds(frame: CapturedFrame): Set<string> {
  return new Set(cells(frame).map((cell) => cell.bg));
}

function tokenColours(theme: Theme, tokens: readonly ColourToken[]): Set<string> {
  return new Set(tokens.map((token) => theme.colours[token]));
}

describe("the first frame", () => {
  afterEach(closeHandles);

  test("with no settings file, the background is the hacopa theme's", async () => {
    const { setup } = await mountFrame(startLook({ HACOPA_HOME: freshHome() }));
    expect(backgrounds(setup.captureSpans())).toEqual(new Set([HACOPA.colours.background]));
  });

  for (const theme of THEMES) {
    test(`with the ${theme.name} theme set, the background, text, border, accent, selection and focus are its tokens`, async () => {
      const { app, fixture } = await loadedApp(0, (_handle, env) => {
        setUserSetting(env, "theme", theme.name);
      });
      const { setup } = await mountFrame(startLook(fixture.env), {
        app,
        width: 80,
        children: <FocusedList />,
      });
      await step(setup, () => app.actions.showPage("tickets"));
      const frame = setup.captureSpans();
      expect(strayColours(frame, theme)).toEqual([]);
      expect(backgrounds(frame)).toEqual(tokenColours(theme, ["background", "selection"]));
      expect(textColours(frame)).toEqual(
        tokenColours(theme, ["text", "mutedText", "border", "accent", "focus"]),
      );
      const { colours } = theme;
      const header = lines(setup.captureCharFrame())[0] ?? "";
      const list = rowOf(setup.captureCharFrame(), "┌─Tickets");
      const roles = {
        "the empty area": { bg: cellAt(frame, frame.lines.length - 1, 0).bg },
        "the project's name": cellOf(setup, "demo"),
        "the lit tab": cellOf(setup, "Tickets"),
        "the header's rule": cellAt(frame, 1, 0),
        "the lit tab's mark": cellAt(frame, 1, columnOf(header, "Tickets") - 1),
        "the selected view's mark": cellAt(frame, 1, columnOf(header, "Board")),
        "a footer key": cellOf(setup, "↑"),
        "the focused list's border": cellOf(setup, "┌─Tickets"),
        "the cursor mark": cellOf(setup, CURSOR, list),
        "the cursor row's text": cellOf(setup, "one", list),
        "another row's text": cellOf(setup, "two", list),
      };
      expect(roles).toEqual({
        "the empty area": { bg: colours.background },
        "the project's name": { char: "d", fg: colours.accent, bg: colours.background },
        "the lit tab": { char: "T", fg: colours.text, bg: colours.background },
        "the header's rule": { char: "─", fg: colours.border, bg: colours.background },
        "the lit tab's mark": { char: "━", fg: colours.accent, bg: colours.background },
        "the selected view's mark": { char: "─", fg: colours.focus, bg: colours.background },
        "a footer key": { char: "↑", fg: colours.accent, bg: colours.background },
        "the focused list's border": { char: "┌", fg: colours.focus, bg: colours.background },
        "the cursor mark": { char: CURSOR, fg: colours.focus, bg: colours.selection },
        "the cursor row's text": { char: "o", fg: colours.text, bg: colours.selection },
        "another row's text": { char: "t", fg: colours.text, bg: colours.background },
      });
    });
  }
});

describe("which theme the frame is drawn in", () => {
  afterEach(closeHandles);

  test("the project's catppuccin-latte over the user's github-dark; cleared, github-dark", async () => {
    const { app, handle, fixture } = await loadedApp(0, async (handle, env) => {
      setUserSetting(env, "theme", "github-dark");
      await setProjectSetting(handle, { key: "theme", value: "catppuccin-latte" }, env);
    });
    const { setup } = await mountFrame(startLook(fixture.env), { app });
    let frame = setup.captureSpans();
    expect(strayColours(frame, CATPPUCCIN_LATTE)).toEqual([]);
    expect(backgrounds(frame)).toEqual(new Set([CATPPUCCIN_LATTE.colours.background]));

    await setProjectSetting(handle, { key: "theme", value: undefined }, fixture.env);
    await step(setup, () => app.actions.refresh());
    frame = setup.captureSpans();
    expect(strayColours(frame, GITHUB_DARK)).toEqual([]);
    expect(backgrounds(frame)).toEqual(new Set([GITHUB_DARK.colours.background]));
  });

  test("set to monokai with hacopa settings set, the first frame is Monokai", async () => {
    const home = freshHome();
    const set = await runCli(["settings", "set", "theme", "monokai", "--scope", "user"], {
      home,
      commands: COMMANDS,
    });
    expect(set.exitCode).toBe(0);
    const { setup } = await mountFrame(startLook({ HACOPA_HOME: home }));
    const frame = setup.captureSpans();
    expect(strayColours(frame, MONOKAI)).toEqual([]);
    expect(backgrounds(frame)).toEqual(new Set([MONOKAI.colours.background]));
  });

  test("the theme name nope in settings.json draws the default theme and shows the notice", async () => {
    const env = { HACOPA_HOME: freshHome() };
    writeFileSync(settingsPath(env), '{ "theme": "nope" }\n');
    const log = createLogger({ folder: mkdtempSync(join(env.HACOPA_HOME, "log-")), front: "tui" });
    const app = createAppStore({ log, env });
    const { setup } = await mountFrame(startLook(env), { app, width: 80 });
    const notice = lineWith(setup.captureCharFrame(), 'there is no theme "nope"');
    expect(notice).toContain(
      'there is no theme "nope"; showing hacopa; the themes: catppuccin-frappe,',
    );
    expect(notice.trimEnd()).toEndWith("…");
    expect(notice.trimEnd()).toHaveLength(79);
    const frame = setup.captureSpans();
    expect(strayColours(frame, HACOPA)).toEqual([]);
    expect(backgrounds(frame)).toEqual(new Set([HACOPA.colours.background]));
    expect(textColours(frame)).toContain(HACOPA.colours.error);
  });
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
      new Set([LIGHT.colours.accent, LIGHT.colours.mutedText, LIGHT.colours.border]),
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
