import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ManualClock } from "@opentui/core/testing";
import { act } from "react";
import pkg from "../../../package.json" with { type: "json" };
import { ICONS } from "../../../src/core/icons.ts";
import { CATPPUCCIN_LATTE } from "../../../src/core/themes/catppuccin-latte.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { HIGH_CONTRAST_DARK } from "../../../src/core/themes/high-contrast-dark.ts";
import { THEME_NAMES } from "../../../src/core/themes/registry.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { installAgentSkills } from "../../../src/service/agent-skills.ts";
import { createProject } from "../../../src/service/projects.ts";
import { listStatuses } from "../../../src/service/statuses.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { projectDatabasePath, registryPath } from "../../../src/store/paths.ts";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import {
  BINDING_AREAS,
  GLOBAL_SECTIONS,
  PROJECT_SECTIONS,
  type SectionKey,
} from "../../../src/tui/settings/fields.ts";
import { type AppStore, createAppStore } from "../../../src/tui/state/app-state.ts";
import { FLASH_MS } from "../../../src/tui/widgets/save-mark.tsx";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { freshHome, workFolder } from "../../workspace.ts";
import { footerOf, type HarnessOptions, mountApp } from "../commands/harness.tsx";
import { CURSOR, labelFocused, tabToField, unmark, until as waitUntil } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import {
  closeHandles,
  databaseHash,
  type LoadedApp,
  loadedApp,
  screenKinds,
  topKind,
} from "../state/helpers.ts";
import {
  cellColours,
  columnOf,
  lines,
  lineWith,
  rowOf,
  strayColours,
} from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** The Tickets page with the settings opened over it by `,`. */
async function openSettings(app: AppStore, options: HarnessOptions = {}) {
  const clock = new ManualClock();
  app.actions.showPage("tickets");
  const harness = await mountApp(mount, {
    app,
    followLook: true,
    ...options,
    renderer: { clock, width: 100, height: 40, ...options.renderer },
  });
  const { setup } = harness;
  const press = (key: Parameters<typeof setup.mockInput.pressKey>[0]) =>
    step(setup, () => setup.mockInput.pressKey(key));
  const arrow = (direction: "up" | "down" | "left" | "right") =>
    step(setup, () => setup.mockInput.pressArrow(direction));
  const tab = (shift = false) => step(setup, () => setup.mockInput.pressTab({ shift }));
  const enter = () => step(setup, () => setup.mockInput.pressEnter());
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  /** Draws frames until the check holds: a save runs after the key that commits it. */
  const until = (check: () => boolean) => waitUntil(setup, check);
  const sections = [
    ...(app.getState().project === null ? [] : PROJECT_SECTIONS),
    ...GLOBAL_SECTIONS,
  ].map((section) => section.key);
  /** From the sidebar, the section's pane on show; focus stays in the sidebar. */
  const show = async (key: SectionKey) => {
    let frame = await press("HOME");
    for (let at = 0; at < sections.indexOf(key); at++) frame = await arrow("down");
    return frame;
  };
  /** Focus on the field labelled `label` of the section on show. */
  const field = (label: string) => tabToField(setup, label);
  /** From the sidebar, focus in the section: its first field, its key table or its statuses. */
  const open = async (key: SectionKey) => {
    await show(key);
    return arrow("right");
  };
  const frame = await press(",");
  return {
    ...harness,
    clock,
    frame,
    press,
    arrow,
    tab,
    enter,
    type,
    pressEscape,
    until,
    field,
    show,
    open,
  };
}

type Settings = Awaited<ReturnType<typeof openSettings>>;

/** The pane's side of a frame line: what is right of the sidebar's border. */
function paneSide(line: string): string {
  return line.slice(line.indexOf("│") + 1);
}

/** The sidebar's side of a frame line, its runs of spaces squeezed to one. */
function sidebarSide(line: string): string {
  const border = line.indexOf("│");
  return (border < 0 ? "" : line.slice(0, border)).trim().replace(/\s+/g, " ");
}

/** The sidebar's entries, top to bottom, the cursor's mark left out. */
function sidebarOf(frame: string): string[] {
  const all = lines(frame);
  const belowHeader = all.findIndex((line) => /^[─━]+$/.test(line)) + 1;
  return all
    .slice(belowHeader)
    .map((line) => sidebarSide(unmark(line)))
    .filter((entry) => entry !== "");
}

/** The sidebar entry the cursor is on, or undefined. */
function sidebarCursor(frame: string): string | undefined {
  const line = lines(frame).find((each) => sidebarSide(each).includes(CURSOR));
  return line === undefined ? undefined : sidebarSide(unmark(line));
}

/** The row of the sidebar entry that holds `name`. */
function sidebarRow(frame: string, name: string): number {
  return lines(frame).findIndex((line) => sidebarSide(line).includes(name));
}

/**
 * The rows of the open select's list, which starts at the column of the pane's cursor mark, as `text`
 * and the `column` where it starts.
 */
function listRows(frame: string): { row: number; text: string; column: number; cursor: boolean }[] {
  const all = lines(frame);
  const marked = all.find((line) => paneSide(line).includes(CURSOR)) ?? "";
  const start = marked.length - paneSide(marked).length + paneSide(marked).indexOf(CURSOR);
  if (start < 0 || !marked.includes(CURSOR)) return [];
  return all.flatMap((line, row) => {
    const option = line.slice(start).match(/^(.)( +)(\S+)/);
    if (option === null || (option[1] !== CURSOR && option[1] !== " ")) return [];
    const text = option[3] ?? "";
    return [
      { row, text, column: start + 1 + (option[2]?.length ?? 0), cursor: option[1] === CURSOR },
    ];
  });
}

/** The option under the open select's cursor. */
function optionUnderCursor(frame: string): string | undefined {
  return listRows(frame).find((row) => row.cursor)?.text;
}

/** The row and column of an open select's option, or row -1 when no row shows it. */
function optionAt(frame: string, label: string): { row: number; column: number } {
  return listRows(frame).find((row) => row.text === label) ?? { row: -1, column: 0 };
}

/** Runs the renderer's clock past the save mark's brief flash. */
async function settleMarks(settings: Settings) {
  for (let tick = 0; tick < 5; tick++) {
    await step(settings.setup, () => settings.clock.advance(FLASH_MS / 2));
  }
}

/** Whether focus is in the sidebar, whose footer offers to open a section. */
function inSidebar(settings: Settings): boolean {
  return footerOf(settings.setup.captureCharFrame()).includes("→ Open");
}

/** Every option of the open select, first to last. */
async function optionsOfOpenSelect(settings: Settings): Promise<string[]> {
  let frame = await settings.press("HOME");
  const seen: string[] = [];
  for (let option = optionUnderCursor(frame); option !== undefined; ) {
    if (seen.at(-1) === option) break;
    seen.push(option);
    frame = await settings.arrow("down");
    option = optionUnderCursor(frame);
  }
  return seen;
}

/** The pane's side of the frame's row that holds `text`, the cursor's mark left out. */
function paneOf(frame: string, text: string): string {
  return paneSide(unmark(lineWith(frame, text))).trim();
}

/** The pane's side of the row its cursor is on, the mark left out, or undefined. */
function paneCursor(frame: string): string | undefined {
  const line = lines(frame).find((each) => paneSide(each).includes(CURSOR));
  return line === undefined ? undefined : paneSide(unmark(line)).trim();
}

/** Which command layers are active, by command id. */
function activeIds(settings: Settings): string[] {
  return settings.keymap
    .getCommandEntries({ visibility: "active" })
    .map((entry) => entry.command.name);
}

function userSettingsFile(loaded: LoadedApp): Record<string, unknown> {
  const file = join(loaded.fixture.env.HACOPA_HOME, "settings.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

function emptyApp(): AppStore {
  const home = freshHome();
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const env = { HACOPA_HOME: home };
  setUserSetting(env, "icons", "unicode");
  return createAppStore({ log, env });
}

/** An app with no project, whose home folder holds these agents' folders. */
function agentsApp(...agentFolders: string[]): { app: AppStore; user: string; home: string } {
  const home = freshHome();
  const user = mkdtempSync(join(home, "user-"));
  for (const folder of agentFolders) mkdirSync(join(user, folder), { recursive: true });
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const env = { HACOPA_HOME: home, HOME: user };
  setUserSetting(env, "icons", "unicode");
  return { app: createAppStore({ log, env }), user, home };
}

describe("the updates section", () => {
  test("the checkbox turns the check off and on, and the hint names this version", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    let frame = await settings.open("updates");
    expect(frame).toContain("▣ Check at start, once a day");
    expect(frame).toContain(`This is hacopa ${pkg.version}.`);
    frame = await settings.press(" ");
    await settings.until(() => !loaded.app.getState().user.updateCheck);
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode", updateCheck: false });
    expect(settings.setup.captureCharFrame()).toContain("□ Check at start, once a day");
    await settings.press(" ");
    await settings.until(() => loaded.app.getState().user.updateCheck);
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode", updateCheck: true });
  });

  test("a newer release the check found shows with the command that installs it", async () => {
    const loaded = await loadedApp();
    loaded.app.actions.showUpdate({ latest: "99.0.0", command: "brew upgrade hacopa" });
    const settings = await openSettings(loaded.app);
    const frame = await settings.open("updates");
    expect(frame).toContain("99.0.0 is available: brew upgrade hacopa");
  });
});

describe("the coding agents section", () => {
  test("with no agent found, it says so and has no form", async () => {
    const { app } = agentsApp();
    const settings = await openSettings(app);
    const frame = await settings.open("agents");
    expect(frame).toContain("No coding agent was found in your home folder.");
    expect(inSidebar(settings)).toBe(true);
  });

  test("a checkbox per agent found installs the skill when ticked and removes it when not", async () => {
    const { app, user, home } = agentsApp(".claude", ".codex");
    const settings = await openSettings(app);
    let frame = await settings.open("agents");
    expect(frame).toContain("Claude Code");
    expect(frame).toContain("Codex and others");
    expect(frame).toContain("□ Installed");
    expect(frame).not.toContain("Cursor");
    expect(frame).toContain("/.claude/skills/hacopa");
    const stub = join(user, ".claude", "skills", "hacopa", "SKILL.md");
    const stored = () => JSON.parse(readFileSync(join(home, "settings.json"), "utf8")).agentSkills;

    frame = await settings.press(" ");
    await settings.until(() => existsSync(stub));
    await settings.until(() => app.getState().agentTargets[0]?.installed === true);
    expect(stored()).toEqual(["claude"]);

    await settings.press(" ");
    await settings.until(() => !existsSync(stub));
    await settings.until(() => app.getState().agentTargets[0]?.installed === false);
    expect(stored()).toEqual([]);
  });

  test("a tick keeps what the CLI installed since the screen was drawn", async () => {
    const { app, user, home } = agentsApp(".claude", ".gemini");
    const settings = await openSettings(app);
    await settings.open("agents");
    installAgentSkills({ HACOPA_HOME: home, HOME: user }, ["gemini"]);
    await settings.press(" ");
    await settings.until(() => app.getState().agentTargets[0]?.installed === true);
    const stored = JSON.parse(readFileSync(join(home, "settings.json"), "utf8")).agentSkills;
    expect(stored).toEqual(["claude", "gemini"]);
    expect(existsSync(join(user, ".gemini", "skills", "hacopa", "SKILL.md"))).toBe(true);
  });

  test("a refused tick shows why and goes back, leaving nothing unsaved", async () => {
    const { app, user } = agentsApp(".claude");
    mkdirSync(join(user, ".claude", "skills", "hacopa"), { recursive: true });
    writeFileSync(join(user, ".claude", "skills", "hacopa", "SKILL.md"), "# Mine\n");
    const settings = await openSettings(app);
    await settings.open("agents");
    await settings.press(" ");
    const frame = await settings.until(() =>
      settings.setup.captureCharFrame().includes("the skill was not changed"),
    );
    expect(frame).toContain("□ Installed");
    await settings.pressEscape();
    await settings.pressEscape();
    expect(topKind({ app })).toBe("tickets");
  });
});

describe("opening the settings", () => {
  test("`,` pushes the settings page over the one on show, and escape goes back", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    expect(screenKinds({ app })).toEqual(["tickets", "settings"]);

    await settings.press(",");
    expect(app.getState().screens).toHaveLength(2);

    await settings.pressEscape();
    expect(screenKinds({ app })).toEqual(["tickets"]);
  });

  test("the sidebar lists the project's sections, then the global ones, and opens on General", async () => {
    const { app } = await loadedApp();
    const { frame } = await openSettings(app);
    expect(sidebarOf(frame)).toEqual([
      "Settings",
      "Project",
      "General",
      "Statuses 4",
      "Global",
      "Appearance",
      "Profile",
      `Keys ${APP_COMMANDS.length}`,
      "Coding agents",
      "Updates",
    ]);
    expect(sidebarCursor(frame)).toBe("General");
    expect(paneOf(frame, "General")).toStartWith("General ─");
    expect(paneOf(frame, "Only in")).toBe("Only in demo");
  });

  test("with no project open, only the global sections show, from Appearance", async () => {
    const { frame } = await openSettings(emptyApp());
    expect(frame).not.toContain("Project");
    expect(frame).not.toContain("General");
    expect(frame).not.toContain("Statuses");
    expect(sidebarCursor(frame)).toBe("Appearance");
    expect(frame).toContain("Appearance ─");
  });

  test("up and down in the sidebar show each section beside it", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    const titles: Record<SectionKey, string> = {
      general: "Startup page",
      statuses: "In progress",
      appearance: "Icons",
      profile: "Your name",
      keys: "Editing keys",
      agents: "No coding agent was found",
      updates: "Check at start, once a day",
    };
    for (const [key, shown] of Object.entries(titles)) {
      const frame = await settings.show(key as SectionKey);
      expect(paneOf(frame, shown)).toContain(shown);
    }
  });

  test("the sidebar's footer offers the moves, Open and Back", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app, { renderer: { width: 140, height: 40 } });
    expect(footerOf(settings.frame)).toStartWith("↑↓ Move  → Open  esc Back  tab Next");
  });

  test("right or enter goes into the section, escape comes back, and escape again leaves", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.arrow("right");
    expect(activeIds(settings)).toContain("field.paste");
    await settings.pressEscape();
    expect(inSidebar(settings)).toBe(true);
    expect(topKind({ app })).toBe("settings");

    await settings.show("statuses");
    await settings.enter();
    expect(activeIds(settings)).toContain("statuses.add");
    await settings.pressEscape();
    expect(activeIds(settings)).not.toContain("statuses.add");
    await settings.pressEscape();
    expect(screenKinds({ app })).toEqual(["tickets"]);
  });

  test("tab walks from the sidebar into the section and out again, wrapping", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.show("appearance");
    await settings.tab();
    expect(footerOf(settings.setup.captureCharFrame())).toContain("Change");
    await settings.tab();
    await settings.tab();
    expect(inSidebar(settings)).toBe(true);
    await settings.tab(true);
    expect(labelFocused(settings.setup, "Icons")).toBe(true);
    expect(activeIds(settings)).toContain("select.open");
  });
});

describe("a section's form", () => {
  test("up and down move between its fields and stop at its ends", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("general");
    expect(activeIds(settings)).toContain("field.paste");
    await settings.arrow("up");
    expect(activeIds(settings)).toContain("field.paste");
    expect(labelFocused(settings.setup, "Name")).toBe(true);
    for (let at = 0; at < 6; at++) await settings.arrow("down");
    expect(activeIds(settings)).toContain("field.paste");
    expect(inSidebar(settings)).toBe(false);
    expect(labelFocused(settings.setup, "Hide Done after days")).toBe(true);
  });

  test("left goes back to the sidebar from a part with no use for it, never from a select", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("appearance");
    for (let at = 0; at < 20; at++) await settings.arrow("left");
    expect(inSidebar(settings)).toBe(false);
    await settings.pressEscape();
    await settings.open("statuses");
    expect(inSidebar(settings)).toBe(false);
    await settings.arrow("left");
    expect(inSidebar(settings)).toBe(true);
  });

  test("an open select's list keeps left, so the footer offers no Back", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app, { renderer: { width: 140, height: 40 } });
    await settings.open("appearance");
    const frame = await settings.enter();
    expect(activeIds(settings)).toContain("select.choose");
    expect(footerOf(frame)).not.toContain("Back");
    await settings.arrow("left");
    expect(activeIds(settings)).toContain("select.choose");
    expect(inSidebar(settings)).toBe(false);
  });

  test("a section of one field offers no move", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    expect(footerOf(await settings.open("profile"))).not.toContain("Move");
    await settings.pressEscape();
    expect(footerOf(await settings.open("appearance"))).toContain("↑↓ Move");
  });

  test("each field has what it does under it", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    const frame = await settings.show("profile");
    expect(rowOf(frame, "Signs your comments")).toBe(rowOf(frame, "Your name") + 1);
  });

  test("on a select the footer offers Change and no Save, and escape reads Back", async () => {
    const settings = await openSettings(emptyApp(), { renderer: { width: 140, height: 40 } });
    const frame = await settings.arrow("right");
    expect(footerOf(frame)).toStartWith("←→ Change  ↑↓ Move  enter Choose  esc Back");
    expect(footerOf(frame)).not.toContain("Save");
    await settings.pressEscape();
    const named = await settings.open("profile");
    expect(footerOf(named)).toContain("ctrl+s Save");
    expect(footerOf(named)).toContain("esc Back");
  });

  test("the global theme offers every theme in the registry, twenty-two in all", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("appearance");
    await settings.enter();
    const offered = await optionsOfOpenSelect(settings);
    expect(offered).toEqual([...THEME_NAMES]);
    expect(offered).toHaveLength(22);
  });

  test("right on the global theme repaints the frame at once, and settings.json holds it", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    expect(strayColours(settings.setup.captureSpans(), HACOPA)).toEqual([]);

    await settings.open("appearance");
    await settings.arrow("right");
    await settings.until(() => loaded.app.getState().theme === HIGH_CONTRAST_DARK);

    expect(strayColours(settings.setup.captureSpans(), HIGH_CONTRAST_DARK)).toEqual([]);
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode", theme: "high-contrast-dark" });
    expect(paneOf(settings.setup.captureCharFrame(), "Theme")).toContain("high-contrast-dark");
  });

  test("a change shows a spinner while saving, then Saved as soon as it lands", async () => {
    const loaded = await loadedApp();
    const { setUserSetting } = loaded.app.actions;
    let release = () => {};
    let holdFirst = true;
    loaded.app.actions.setUserSetting = (key, value) => {
      if (!holdFirst) return setUserSetting(key, value);
      holdFirst = false;
      return new Promise((resolve) => {
        release = () => void setUserSetting(key, value).then(resolve);
      });
    };
    const settings = await openSettings(loaded.app);
    await settings.open("appearance");
    const spinning = await settings.arrow("right");
    expect(paneOf(spinning, "Theme")).toMatch(/▾\s+\S$/);
    expect(paneOf(spinning, "Theme")).not.toContain("Saved");
    release();
    await settings.until(() => loaded.app.getState().theme === HIGH_CONTRAST_DARK);
    expect(paneOf(settings.setup.captureCharFrame(), "Theme")).toMatch(/▾\s+✓ Saved$/);
    await settleMarks(settings);
    expect(paneOf(settings.setup.captureCharFrame(), "Theme")).toMatch(/▾\s+✓ Saved$/);
    await settings.arrow("down");
    expect(paneOf(settings.setup.captureCharFrame(), "Theme")).toMatch(/✓ Saved$/);
    expect(paneOf(settings.setup.captureCharFrame(), "Icons")).not.toContain("Saved");

    // The mark goes with the last field saved.
    await settings.arrow("right");
    await settings.until(() => loaded.app.getState().user.icons === "nerd-font");
    await settleMarks(settings);
    const frame = settings.setup.captureCharFrame();
    // In Nerd Font the arrow and the check are glyphs outside the test's set.
    expect(paneOf(frame, "Icons")).toMatch(/^Icons\s+Nerd Font\s+\S\s+\S Saved$/u);
    expect(paneOf(frame, "Theme")).not.toContain("Saved");
  });

  test("a mark moves no field: every row keeps its room", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app, { renderer: { width: 80, height: 24 } });
    await settings.arrow("right");
    await settings.arrow("down");
    await settings.arrow("right");
    await settleMarks(settings);
    const frame = settings.setup.captureCharFrame();
    expect(lineWith(frame, "Startup page")).toContain("✓ Saved");
    expect(lineWith(frame, "Startup page").indexOf("▾")).toBe(
      lineWith(frame, "Theme").indexOf("▾"),
    );
  });

  test("a click on the section on show keeps the mark", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.open("appearance");
    await settings.arrow("right");
    await settleMarks(settings);
    const frame = settings.setup.captureCharFrame();
    const row = sidebarRow(frame, "Appearance");
    await step(settings.setup, () =>
      settings.setup.mockMouse.click(columnOf(lines(frame)[row] ?? "", "Appearance"), row),
    );
    expect(paneOf(settings.setup.captureCharFrame(), "Theme")).toMatch(/✓ Saved$/);
  });

  test("an earlier save of the field that answers late leaves the later one's mark alone", async () => {
    const loaded = await loadedApp();
    const { setUserSetting } = loaded.app.actions;
    let answerFirst: () => void = () => {};
    let calls = 0;
    loaded.app.actions.setUserSetting = (key, value) => {
      calls++;
      if (calls > 1) return setUserSetting(key, value);
      return new Promise((resolve) => {
        answerFirst = () => resolve("a user name cannot be blank");
      });
    };
    const settings = await openSettings(loaded.app);
    await settings.open("profile");
    await settings.type("Bo");
    await settings.enter();
    await settings.press("BACKSPACE");
    await settings.press("BACKSPACE");
    await settings.type("Ada");
    await settings.enter();
    await settings.until(() => loaded.app.getState().user.name === "Ada");
    await step(settings.setup, () => answerFirst());
    await settleMarks(settings);
    const frame = settings.setup.captureCharFrame();
    expect(paneOf(frame, "Your name")).toMatch(/Ada\s+✓ Saved$/);
    expect(frame).not.toContain("cannot be blank");
  });

  test("a save that throws leaves no spinner", async () => {
    const loaded = await loadedApp();
    loaded.app.actions.setUserSetting = () => Promise.reject(new Error("disk gone"));
    const settings = await openSettings(loaded.app);
    await settings.open("appearance");
    await settings.arrow("right");
    await step(settings.setup, () => Bun.sleep(5));
    await settleMarks(settings);
    expect(paneOf(settings.setup.captureCharFrame(), "Theme")).toMatch(/▾$/);
    expect(loaded.app.getState().noticeKind).toBe("error");
  });

  test("a typed name is marked once saved, and typing again takes the mark away", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.open("profile");
    await settings.type("Ada");
    expect(settings.setup.captureCharFrame()).not.toContain("✓ Saved");
    await settings.enter();
    await settings.until(() => loaded.app.getState().user.name === "Ada");
    await settleMarks(settings);
    expect(paneOf(settings.setup.captureCharFrame(), "Your name")).toMatch(/Ada\s+✓ Saved$/);
    const typed = await settings.type("x");
    expect(paneOf(typed, "Your name")).not.toContain("Saved");
  });

  test("a refused value gets no mark", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.open("profile");
    const typed = paneOf(await settings.press(" "), "Your name");
    await settings.enter();
    await settings.until(() => settings.setup.captureCharFrame().includes("cannot be blank"));
    await settleMarks(settings);
    const frame = settings.setup.captureCharFrame();
    expect(frame).not.toContain("✓ Saved");
    expect(paneOf(frame, "Your name")).toBe(typed);
  });

  test("an icon change applies at once", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.open("appearance");
    await settings.arrow("down");
    expect(await settings.enter()).toContain(ICONS.unicode.expanded);
    await settings.arrow("down");
    await settings.enter();
    await settings.until(() => loaded.app.getState().user.icons === "nerd-font");
    expect(userSettingsFile(loaded)).toEqual({ icons: "nerd-font" });
    const frame = settings.setup.captureCharFrame();
    expect(frame).toContain("Nerd Font");
    expect(frame).toContain(ICONS["nerd-font"].expanded);
    expect(frame).not.toContain(ICONS.unicode.expanded);
  });

  test("the selects open over the text below them, and a click chooses", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.show("keys");
    await settings.tab();
    const frame = await settings.enter();
    for (const family of ["Automatic", "mac", "pc"]) {
      expect(optionAt(frame, family).row).toBeGreaterThan(rowOf(frame, "Editing keys"));
    }
    const at = optionAt(frame, "pc");
    await step(settings.setup, () => settings.setup.mockMouse.click(at.column, at.row));
    await settings.until(() => loaded.app.getState().user.editingKeys === "pc");
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode", editingKeys: "pc" });
  });

  test("escape in an open select closes the list and leaves focus on the field", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("appearance");
    expect(await settings.enter()).toContain("catppuccin-latte");
    const frame = await settings.pressEscape();
    expect(frame).not.toContain("catppuccin-latte");
    expect(activeIds(settings)).toContain("select.open");
    expect(topKind({ app })).toBe("settings");
  });

  test("escape with a typed name not yet saved goes back to the sidebar and saves nothing", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.open("profile");
    await settings.type("Ada");
    const frame = await settings.pressEscape();
    expect(inSidebar(settings)).toBe(true);
    expect(paneOf(frame, "Your name")).not.toContain("Ada");
    // Any save would have been queued before this read.
    await act(() => loaded.app.actions.refresh());
    expect(loaded.app.getState().user.name).toBeUndefined();
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode" });
  });

  test("a click on another section saves a typed name, once", async () => {
    const loaded = await loadedApp();
    const saved: unknown[] = [];
    const { setUserSetting } = loaded.app.actions;
    loaded.app.actions.setUserSetting = (key, value) => {
      saved.push(value);
      return setUserSetting(key, value);
    };
    const settings = await openSettings(loaded.app);
    await settings.open("profile");
    const frame = await settings.type("Ada");
    const row = rowOf(frame, "Keys");
    await step(settings.setup, () =>
      settings.setup.mockMouse.click(columnOf(lines(frame)[row] ?? "", "Keys"), row),
    );
    await settings.until(() => loaded.app.getState().user.name === "Ada");
    await act(() => loaded.app.actions.refresh());
    expect(saved).toEqual(["Ada"]);
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode", name: "Ada" });
    expect(settings.setup.captureCharFrame()).toContain("Editing keys");
  });

  test("focus stays on its field while another screen covers the settings", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("profile");
    expect(activeIds(settings)).toContain("field.paste");
    await step(settings.setup, () => app.actions.pushScreen("docs"));
    expect(activeIds(settings)).not.toContain("field.paste");
    await step(settings.setup, () => app.actions.popScreen());
    expect(activeIds(settings)).toContain("field.paste");
  });

  test("in a section of several fields, focus comes back to the field it was on, not the first", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("general");
    await settings.field("New tickets start in");
    expect(activeIds(settings)).toContain("select.open");
    await step(settings.setup, () => app.actions.pushScreen("docs"));
    await step(settings.setup, () => app.actions.popScreen());
    expect(activeIds(settings)).toContain("select.open");
    expect(labelFocused(settings.setup, "New tickets start in")).toBe(true);
  });

  test("your name saves when focus leaves it, and an empty one clears it", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.open("profile");
    await settings.type("Ada");
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode" });

    await settings.tab();
    await settings.until(() => loaded.app.getState().user.name === "Ada");
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode", name: "Ada" });

    await settings.tab();
    for (let typed = 0; typed < 3; typed++) await settings.press("BACKSPACE");
    await settings.enter();
    await settings.until(() => loaded.app.getState().user.name === undefined);
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode" });
  });

  test("a refused value shows its message under the field, not as the notice, and writes nothing", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.open("profile");
    await settings.press(" ");
    await settings.enter();
    const message = "a user name cannot be blank";
    const shown = await settings.until(() => settings.setup.captureCharFrame().includes(message));
    const row = rowOf(shown, message);
    expect(row).toBe(rowOf(shown, "Your name") + 1);
    const start = columnOf(lineWith(shown, message), message);
    const glyphs = cellColours(settings.setup.captureSpans(), row)
      .slice(start, start + message.length)
      .filter((cell) => cell.char !== " ");
    expect(new Set(glyphs.map((cell) => cell.fg))).toEqual(new Set([HACOPA.colours.error]));
    expect(userSettingsFile(loaded)).toEqual({ icons: "unicode" });
    expect(loaded.app.getState().notice).toBeNull();
  });
});

describe("the key bindings", () => {
  test("list every command with its keys, a rebound one included, by area", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app, {
      settings: { keyBindings: { "app.quit": ["x"] } },
      renderer: { width: 100, height: 60 },
    });
    const frame = await settings.show("keys");
    expect(paneOf(frame, "Quit")).toMatch(/^App\s+Quit\s+x\b/);
    expect(paneCursor(frame)).toContain("Quit");
    expect(paneOf(frame, "Refresh")).toMatch(/^Refresh\s+ctrl\+r\b/);
    expect(paneOf(frame, "Next view")).toMatch(/^Tickets\s+Next view\s+]/);
    expect(frame).toContain("app.quit: rebind it under keyBindings");
  });

  test("sit under the editing keys, in the section headed Keys", async () => {
    const { app } = await loadedApp();
    const frame = await (await openSettings(app)).show("keys");
    expect(paneOf(frame, "Keys ─")).toStartWith("Keys ─");
    const hint = rowOf(frame, "Copy, paste and word keys");
    expect(hint).toBe(rowOf(frame, "Editing keys") + 1);
    expect(hint).toBeLessThan(rowOf(frame, "Filter") - 1);
  });

  test("every command falls in an area of its own", () => {
    const named = new Set(BINDING_AREAS.flatMap(([, firsts]) => firsts));
    const firsts = new Set(APP_COMMANDS.map((spec) => spec.id.slice(0, spec.id.indexOf("."))));
    expect([...firsts].filter((first) => !named.has(first))).toEqual([]);
  });

  test("show the keys as the footer does: enter, esc and ctrl+r, never return or mod+r", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.open("keys");
    await settings.press("/");
    let frame = await settings.type("refresh");
    expect(paneOf(frame, "Refresh")).toMatch(/Refresh\s+ctrl\+r$/);
    for (const [filter, row, keys] of [
      ["button.press", "Press button", "enter, space"],
      ["dialog.cancel", "Cancel", "esc"],
      ["dialog.previous", "Previous button", "⇧tab, ←, ↑"],
    ] as const) {
      for (let typed = 0; typed < 16; typed++) await settings.press("BACKSPACE");
      frame = await settings.type(filter);
      expect(paneOf(frame, row)).toEndWith(keys);
      expect(frame).not.toContain("return");
      expect(frame).not.toContain("mod+r");
    }
  });

  test("/ filters by name, id or key; escape leaves the filter, and escape again clears it", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("keys");
    expect(footerOf(settings.setup.captureCharFrame())).toContain("/ Filter");
    await settings.press("/");
    let frame = await settings.type("quit");
    expect(paneCursor(frame)).toMatch(/^App\s+Quit/);
    expect(frame).not.toContain("Refresh");
    expect(frame).toContain("app.quit: rebind");

    frame = await settings.pressEscape();
    expect(activeIds(settings)).toContain("settings.clear-filter");
    expect(frame).not.toContain("Refresh");
    frame = await settings.pressEscape();
    expect(frame).toContain("Refresh");
    await settings.pressEscape();
    expect(inSidebar(settings)).toBe(true);
  });

  test("down in the filter moves the table's cursor, and enter takes focus to the table", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("keys");
    await settings.press("/");
    await settings.type("ticket");
    let frame = await settings.arrow("down");
    expect(paneCursor(frame)).toContain("Tickets");
    frame = await settings.enter();
    expect(activeIds(settings)).toContain("rows.down");
    expect(activeIds(settings)).not.toContain("field.paste");
  });

  test("tab walks the sidebar, the editing keys, the filter and the table, and shift+tab walks back", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.show("keys");
    await settings.tab();
    expect(activeIds(settings)).toContain("select.open");
    await settings.tab();
    expect(activeIds(settings)).toContain("field.paste");
    await settings.tab();
    expect(activeIds(settings)).toContain("rows.down");
    expect(activeIds(settings)).not.toContain("field.paste");
    await settings.tab(true);
    expect(activeIds(settings)).toContain("field.paste");
    await settings.tab(true);
    expect(activeIds(settings)).toContain("select.open");
    await settings.tab(true);
    expect(inSidebar(settings)).toBe(true);
  });

  test("up from the table's first row goes to the filter, and down from the editing keys too", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("keys");
    await settings.arrow("up");
    expect(activeIds(settings)).toContain("field.paste");
    await settings.tab(true);
    expect(activeIds(settings)).toContain("select.open");
    expect(footerOf(settings.setup.captureCharFrame())).toContain("↑↓ Move");
    await settings.arrow("up");
    expect(activeIds(settings)).toContain("select.open");
    await settings.arrow("down");
    expect(activeIds(settings)).toContain("field.paste");
    expect(activeIds(settings)).not.toContain("select.open");
  });

  test("with nothing matched, the footer offers no move; cleared, down moves from the first row", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.open("keys");
    await settings.press("/");
    const frame = await settings.type("zzzz");
    expect(frame).toContain("No command matches");
    expect(footerOf(frame)).not.toContain("Move");
    await settings.pressEscape();
    await settings.pressEscape();
    await settings.press("/");
    const moved = await settings.arrow("down");
    expect(moved).toContain("app.refresh: rebind");
  });

  test("at 80x24 the table keeps nine rows under the editing keys", async () => {
    const settings = await openSettings(emptyApp(), { renderer: { width: 80, height: 24 } });
    const frame = await settings.show("keys");
    const rows = lines(frame).filter((line) =>
      /│ +\S.*\s(ctrl\+|⇧|esc|tab|enter|[↑↓←→,?q]|None)/.test(unmark(line)),
    );
    expect(rows.length).toBeGreaterThanOrEqual(9);
  });
});

describe("the project's sections", () => {
  test("the theme offers none and every theme in the registry", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.arrow("right");
    await settings.field("Theme");
    await settings.enter();
    const offered = await optionsOfOpenSelect(settings);
    expect(offered).toEqual(["None", ...THEME_NAMES]);
  });

  test("each theme's hint says which applies", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    expect(settings.frame).toContain("None uses the global theme, hacopa.");
    await settings.arrow("right");
    await settings.field("Theme");
    await settings.arrow("right");
    await settings.arrow("right");
    await settings.until(() => loaded.app.getState().theme === CATPPUCCIN_LATTE);
    await settings.pressEscape();
    const frame = await settings.show("appearance");
    expect(frame).toContain("This one has its own, catppuccin-latte.");
  });

  test("a startup page chosen here is what `hacopa settings get` prints", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.arrow("right");
    await settings.field("Startup page");
    await settings.arrow("right");
    await settings.until(
      () =>
        loaded.app
          .getState()
          .project?.settings.some(
            (entry) => entry.key === "startupPage" && entry.value === "board",
          ) === true,
    );

    const result = await runCli(["settings", "get", "startupPage", "--project", "demo", "--json"], {
      home: loaded.fixture.env.HACOPA_HOME,
      commands: ALL_COMMANDS,
    });
    expect(result.stderr).toBe("");
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      scope: "project",
      key: "startupPage",
      value: "board",
      isDefault: false,
    });
  });

  test("days typed to hide Done tickets are what `hacopa settings get` prints; a bad number is refused under the field", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    const daysOf = () =>
      loaded.app.getState().project?.settings.find((entry) => entry.key === "hideDoneAfterDays")
        ?.value;
    await settings.arrow("right");
    await settings.field("Hide Done after days");
    expect(paneOf(settings.setup.captureCharFrame(), "Hide Done after days")).toContain("Never");
    await settings.type("0");
    await settings.enter();
    const message = "Done tickets hide after a whole number of days from 1 to 9999";
    const frame = await settings.until(() => settings.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "Hide Done after days") + 1);
    expect(daysOf()).toBeNull();

    await settings.press("BACKSPACE");
    await settings.type("14");
    await settings.enter();
    await settings.until(() => daysOf() === 14);
    const result = await runCli(
      ["settings", "get", "hideDoneAfterDays", "--project", "demo", "--json"],
      { home: loaded.fixture.env.HACOPA_HOME, commands: ALL_COMMANDS },
    );
    expect(JSON.parse(result.stdout)).toEqual({
      scope: "project",
      key: "hideDoneAfterDays",
      value: 14,
      isDefault: false,
    });
    expect(loaded.app.getState().project?.hideDoneBefore).toBeNumber();

    for (let typed = 0; typed < 2; typed++) await settings.press("BACKSPACE");
    await settings.enter();
    await settings.until(() => daysOf() === null);
    expect(loaded.app.getState().project?.hideDoneBefore).toBeNull();
  });

  test("a rename to a taken name shows the message under the field and writes nothing", async () => {
    const loaded = await loadedApp();
    const { env } = loaded.fixture;
    await createProject({ cwd: workFolder("taken"), env, name: "taken" });
    const database = projectDatabasePath(loaded.fixture.id, env);
    const registry = readFileSync(registryPath(env), "utf8");
    const before = databaseHash(database);

    const settings = await openSettings(loaded.app);
    await settings.arrow("right");
    for (let typed = 0; typed < 4; typed++) await settings.press("BACKSPACE");
    await settings.type("taken");
    await settings.enter();
    const message = 'a project named "taken" exists';
    const frame = await settings.until(() => settings.setup.captureCharFrame().includes(message));

    expect(rowOf(frame, message)).toBe(rowOf(frame, "Name ") + 1);
    expect(paneOf(frame, "Name ")).toContain("taken");
    expect(loaded.app.getState().project?.name).toBe("demo");
    expect(databaseHash(database)).toBe(before);
    expect(readFileSync(registryPath(env), "utf8")).toBe(registry);
  });

  test("a refusal of a name the field no longer holds shows nothing", async () => {
    const loaded = await loadedApp();
    await createProject({ cwd: workFolder("taken"), env: loaded.fixture.env, name: "taken" });
    const settings = await openSettings(loaded.app);
    await settings.arrow("right");
    for (let typed = 0; typed < 4; typed++) await settings.press("BACKSPACE");
    await settings.type("taken");
    // The refusal of "taken" comes back after "2" is typed.
    await step(settings.setup, () => {
      settings.setup.mockInput.pressEnter();
      settings.setup.mockInput.pressKey("2");
    });
    await act(() => loaded.app.actions.refresh());
    const frame = await step(settings.setup);
    expect(frame).not.toContain("exists");
    expect(paneOf(frame, "Name ")).toContain("taken2");
  });

  test("a project theme applies at once, and none gives the global theme back", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.arrow("right");
    await settings.field("Theme");
    await settings.enter();
    await settings.arrow("down");
    await settings.arrow("down");
    await settings.enter();
    await settings.until(() => loaded.app.getState().theme === CATPPUCCIN_LATTE);
    expect(strayColours(settings.setup.captureSpans(), CATPPUCCIN_LATTE)).toEqual([]);

    await settings.enter();
    await settings.press("HOME");
    await settings.enter();
    await settings.until(() => loaded.app.getState().theme === HACOPA);
    const theme = loaded.app.getState().project?.settings.find((entry) => entry.key === "theme");
    expect(theme?.isDefault).toBe(true);
  });

  test("the starting status moves to the status chosen", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.arrow("right");
    await settings.field("New tickets start in");
    expect(paneOf(settings.setup.captureCharFrame(), "New tickets start in")).toContain("To do");
    await settings.arrow("right");
    const starting = () =>
      loaded.app.getState().project?.statuses.find((status) => status.isStarting)?.name;
    await settings.until(() => starting() === "In progress");
    const stored = await listStatuses(loaded.handle);
    expect(stored.find((status) => status.isStarting)?.name).toBe("In progress");
  });

  test("at 80x24 General shows every field with its hint", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app, { renderer: { width: 80, height: 24 } });
    for (const text of ["Name", "Startup page", "Theme", "New tickets start in"]) {
      expect(settings.frame).toContain(text);
    }
    expect(settings.frame).toContain("The status a new ticket gets.");
  });
});
