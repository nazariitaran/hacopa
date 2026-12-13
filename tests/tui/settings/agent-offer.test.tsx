import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ManualClock } from "@opentui/core/testing";
import { createLogger } from "../../../src/log/logger.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { offerAgentSkill } from "../../../src/tui/settings/agent-offer.ts";
import { type AppStore, createAppStore } from "../../../src/tui/state/app-state.ts";
import { freshHome } from "../../workspace.ts";
import { mountApp } from "../commands/harness.tsx";
import { until } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { screenKinds } from "../state/helpers.ts";
import { focusedButton } from "../widgets/helpers.tsx";

const mount = mountPerTest();

/** An app whose home folder holds these agents' folders, with `settings.json` as given. */
function appWith(settings: Record<string, unknown>, ...agentFolders: string[]) {
  const home = freshHome();
  const user = mkdtempSync(join(home, "user-"));
  for (const folder of agentFolders) mkdirSync(join(user, folder), { recursive: true });
  const env = { HACOPA_HOME: home, HOME: user };
  setUserSetting(env, "icons", "unicode");
  for (const [key, value] of Object.entries(settings)) {
    setUserSetting(env, key as "agentSkills", value);
  }
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const app = createAppStore({ log, env });
  const stored = () => JSON.parse(readFileSync(join(home, "settings.json"), "utf8")).agentSkills;
  const stubIn = (...skills: string[]) => existsSync(join(user, ...skills, "hacopa", "SKILL.md"));
  return { app, stored, stubIn };
}

/** The app as the screens see it, which is the one a dialog opens on. */
async function mounted(store: AppStore) {
  const clock = new ManualClock();
  const harness = await mountApp(mount, {
    app: store,
    renderer: { clock, width: 90, height: 24 },
  });
  const { setup } = harness;
  await step(setup, () => harness.app.actions.showPage("tickets"));
  // A lone escape is told from the start of a sequence once the clock moves on.
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { ...harness, pressEscape };
}

describe("the first-run question about the skill", () => {
  test("offers each agent found, ticked, and installs where it stays ticked", async () => {
    const { app: store, stored, stubIn } = appWith({}, ".claude", ".codex");
    const { setup, app } = await mounted(store);
    let offered: Promise<void> | undefined;
    await step(setup, () => {
      offered = offerAgentSkill(app);
    });
    const frame = await step(setup);
    expect(screenKinds({ app })).toEqual(["tickets", "dialog"]);
    expect(frame).toContain("Install the hacopa skill");
    expect(frame).toContain("▣ Claude Code");
    expect(frame).toContain("▣ Codex and others");
    expect(frame).not.toContain("Cursor");

    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressKey(" "));
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Install ]");
    await step(setup, () => setup.mockInput.pressEnter());
    await offered;
    expect(stored()).toEqual(["claude"]);
    expect([stubIn(".claude", "skills"), stubIn(".agents", "skills")]).toEqual([true, false]);
    const shown = await until(setup, () => app.getState().notice !== null);
    expect(shown).toContain("Installed the hacopa skill for Claude Code");
  });

  test("a cancel stores the answer no, so it is not asked again", async () => {
    const { app: store, stored, stubIn } = appWith({}, ".claude");
    const { setup, app, pressEscape } = await mounted(store);
    let offered: Promise<void> | undefined;
    await step(setup, () => {
      offered = offerAgentSkill(app);
    });
    await step(setup);
    await pressEscape();
    await offered;
    expect(stored()).toEqual([]);
    expect(stubIn(".claude", "skills")).toBe(false);
    await step(setup, () => offerAgentSkill(app));
    expect(screenKinds({ app })).toEqual(["tickets"]);
  });

  test("stores nothing while the question is open, so quitting then asks again", async () => {
    const { app: store, stored } = appWith({}, ".claude");
    const { setup, app } = await mounted(store);
    await step(setup, () => {
      void offerAgentSkill(app);
    });
    await step(setup);
    expect(screenKinds({ app })).toEqual(["tickets", "dialog"]);
    expect(stored()).toBeUndefined();
  });

  test("asks nothing once answered, or while no agent is found", async () => {
    for (const { app: store } of [appWith({ agentSkills: [] }, ".claude"), appWith({})]) {
      const { setup, app } = await mounted(store);
      await step(setup, () => offerAgentSkill(app));
      expect(screenKinds({ app })).toEqual(["tickets"]);
    }
  });
});
