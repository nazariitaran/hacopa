import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type CapturedFrame, type CliRenderer, rgbToHex } from "@opentui/core";
import { type ReactNode, useMemo } from "react";
import { COMMANDS } from "../../src/cli/commands.ts";
import { CATPPUCCIN_LATTE } from "../../src/core/themes/catppuccin-latte.ts";
import { DARK } from "../../src/core/themes/dark.ts";
import { GITHUB_DARK } from "../../src/core/themes/github-dark.ts";
import { LIGHT } from "../../src/core/themes/light.ts";
import { MONOKAI } from "../../src/core/themes/monokai.ts";
import { THEMES } from "../../src/core/themes/registry.ts";
import type { ColourToken, Theme } from "../../src/core/themes/tokens.ts";
import { createLogger } from "../../src/log/logger.ts";
import { setProjectSetting } from "../../src/service/settings.ts";
import { setUserSetting } from "../../src/service/user-settings.ts";
import { settingsPath } from "../../src/store/paths.ts";
import { RootFrame } from "../../src/tui/root-frame.tsx";
import { AppSlotProvider, createAppSlot } from "../../src/tui/shell/app-slot.tsx";
import { type AppStore, createAppStore } from "../../src/tui/state/app-state.ts";
import {
  createLookStore,
  type Look,
  LookProvider,
  type LookStore,
  rendererColours,
  startLook,
} from "../../src/tui/theme.tsx";
import { List } from "../../src/tui/widgets/list.tsx";
import { run as runCli } from "../cli/harness.ts";
import { freshHome } from "../workspace.ts";
import { WithCommands } from "./commands/harness.tsx";
import { DARK_LOOK, type Mounted, mountPerTest, step } from "./render.ts";
import { closeHandles, loadedApp } from "./state/helpers.ts";
import { lineWith } from "./widgets/helpers.tsx";

const mount = mountPerTest();

interface FrameProps {
  store: LookStore;
  /** The app state the frame draws; none until it opens. */
  app?: AppStore | undefined;
  children?: ReactNode;
}

/** The root frame over the top rows only, so the renderer's own background shows below it. */
function Frame({ store, app, children }: FrameProps) {
  const slot = useMemo(() => createAppSlot(app), [app]);
  return (
    <LookProvider store={store}>
      <WithCommands>
        <AppSlotProvider slot={slot}>
          <box height={4} flexShrink={0}>
            <RootFrame />
          </box>
          {children}
        </AppSlotProvider>
      </WithCommands>
    </LookProvider>
  );
}

/** Mounts the frame as `runTui` starts it: the renderer's colours and the look come from `look`. */
async function mountFrame(
  look: Look,
  options: { app?: AppStore; children?: ReactNode; width?: number } = {},
): Promise<{ setup: Mounted; store: LookStore }> {
  let renderer: CliRenderer | undefined;
  const store = createLookStore(look, {
    setBackgroundColor: (colour) => renderer?.setBackgroundColor(colour),
  });
  const setup = await mount(
    <Frame store={store} app={options.app}>
      {options.children}
    </Frame>,
    { width: options.width ?? 40, height: 10, ...rendererColours(look) },
  );
  renderer = setup.renderer;
  const { app } = options;
  if (app !== undefined) await step(setup, () => store.follow(app));
  return { setup, store };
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

  test("with no settings file, the background is the dark theme's", async () => {
    const { setup } = await mountFrame(startLook({ HACOPA_HOME: freshHome() }));
    expect(backgrounds(setup.captureSpans())).toEqual(new Set([DARK.colours.background]));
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
      const roles = {
        "the empty area": { bg: cellAt(frame, 9, 0).bg },
        "the project's name": cellAt(frame, 0, 1),
        "the lit tab": cellAt(frame, 0, 10),
        "the header's rule": cellAt(frame, 1, 0),
        "the lit tab's mark": cellAt(frame, 1, 9),
        "the selected view's mark": cellAt(frame, 1, 56),
        "a footer key": cellAt(frame, 3, 1),
        "the focused list's border": cellAt(frame, 4, 0),
        "the cursor mark": cellAt(frame, 5, 1),
        "the cursor row's text": cellAt(frame, 5, 3),
        "another row's text": cellAt(frame, 6, 3),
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
        "the cursor mark": { char: "›", fg: colours.focus, bg: colours.selection },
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
    expect(notice).toContain('there is no theme "nope"; showing dark; the themes: dark, light,');
    expect(notice.trimEnd()).toEndWith("…");
    expect(notice.trimEnd()).toHaveLength(79);
    const frame = setup.captureSpans();
    expect(strayColours(frame, DARK)).toEqual([]);
    expect(backgrounds(frame)).toEqual(new Set([DARK.colours.background]));
    expect(textColours(frame)).toContain(DARK.colours.error);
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
