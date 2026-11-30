import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import type { CliRenderer } from "@opentui/core";
import { useBindings } from "@opentui/keymap/react";
import { useState } from "react";
import { createLogger } from "../../../src/log/logger.ts";
import { repaintAll } from "../../../src/tui/commands/app-commands.ts";
import { footerHints } from "../../../src/tui/commands/footer.tsx";
import type { CommandSpec } from "../../../src/tui/commands/registry.ts";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import { freshHome } from "../../workspace.ts";
import { mountPerTest, step } from "../render.ts";
import { footerOf, mountApp } from "./harness.tsx";

const mount = mountPerTest();

function Field({ focused }: { focused: boolean }) {
  const [value, setValue] = useState("");
  return (
    <box>
      <input focused={focused} value={value} onInput={setValue} />
      <text content={`value=${value}`} />
    </box>
  );
}

describe("a focused field", () => {
  test("takes q and r as letters and runs no command", async () => {
    const { setup, ran } = await mountApp(mount, { children: <Field focused /> });
    const frame = await step(setup, () => {
      setup.mockInput.pressKey("q");
      setup.mockInput.pressKey("r");
    });
    expect(frame).toContain("value=qr");
    expect(ran).toEqual([]);
  });

  test("keeps ctrl+r and ctrl+c from the global layer", async () => {
    const { setup, ran } = await mountApp(mount, { children: <Field focused /> });
    await step(setup, () => {
      setup.mockInput.pressKey("r", { ctrl: true });
      setup.mockInput.pressCtrlC();
    });
    expect(ran).toEqual([]);
  });

  test("hides the global hints from the footer", async () => {
    const { setup } = await mountApp(mount, { children: <Field focused /> });
    const rows = (await step(setup)).replace(/\n$/, "").split("\n");
    expect(rows.at(-1)?.trim()).toBe("");
  });

  test("with no field focused, q quits and r is no key", async () => {
    const { setup, ran } = await mountApp(mount, { children: <Field focused={false} /> });
    await step(setup, () => {
      setup.mockInput.pressKey("r");
      setup.mockInput.pressKey("q");
    });
    expect(ran).toEqual(["quit"]);
  });
});

describe("quit and refresh", () => {
  test("with the Kitty keyboard protocol, ctrl+c quits and ctrl+shift+c does not", async () => {
    const { setup, ran } = await mountApp(mount, { renderer: { kittyKeyboard: true } });
    await step(setup, () => setup.mockInput.pressKey("c", { ctrl: true, shift: true }));
    expect(ran).toEqual([]);
    await step(setup, () => setup.mockInput.pressCtrlC());
    expect(ran).toEqual(["quit"]);
  });

  test("on macOS, mod+r (the command key) and ctrl+r each run refresh", async () => {
    const { setup, ran } = await mountApp(mount, {
      host: { platform: "macos", super: "supported" },
      renderer: { kittyKeyboard: true },
    });
    await step(setup, () => setup.mockInput.pressKey("r", { super: true }));
    expect(ran).toEqual(["refresh"]);
    await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(ran).toEqual(["refresh", "refresh"]);
  });

  test("on Linux, mod+r is ctrl+r and runs refresh", async () => {
    const { setup, ran, keymap } = await mountApp(mount, { host: { platform: "linux" } });
    await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(ran).toEqual(["refresh"]);
    const entry = keymap
      .getCommandEntries({ visibility: "registered" })
      .find((each) => each.command.name === "app.refresh");
    expect(
      entry?.bindings.map((binding) => keymap.formatKey(binding.sequence[0]?.stroke ?? "")),
    ).toEqual(["ctrl+r"]);
  });

  test("refresh draws the frame again at the same size", async () => {
    const { setup } = await mountApp(mount);
    const before = await step(setup);
    const sizes: string[] = [];
    setup.renderer.on("resize", (width: number, height: number) =>
      sizes.push(`${width}x${height}`),
    );
    const after = await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(sizes).toEqual(["40x9", "40x10"]);
    expect(after).toBe(before);
  });
});

describe("repaintAll", () => {
  function fakeRenderer(width: number, height: number) {
    const sizes: string[] = [];
    const renderer = { width, height, resize: (w: number, h: number) => sizes.push(`${w}x${h}`) };
    return { renderer: renderer as unknown as CliRenderer, sizes };
  }

  test("goes one row smaller and back", () => {
    const { renderer, sizes } = fakeRenderer(80, 24);
    repaintAll(renderer);
    expect(sizes).toEqual(["80x23", "80x24"]);
  });

  test("goes one row taller and back at one row", () => {
    const { renderer, sizes } = fakeRenderer(80, 1);
    repaintAll(renderer);
    expect(sizes).toEqual(["80x2", "80x1"]);
  });

  test("does nothing at a zero size", () => {
    for (const [width, height] of [
      [0, 24],
      [80, 0],
    ] as const) {
      const { renderer, sizes } = fakeRenderer(width, height);
      repaintAll(renderer);
      expect(sizes).toEqual([]);
    }
  });
});

describe("the footer", () => {
  test("shows the global commands, the most used first", async () => {
    const { setup } = await mountApp(mount, { renderer: { width: 80 } });
    expect(footerOf(await step(setup))).toBe(
      "? Help  ctrl+k Commands  q Quit  ctrl+r Refresh  , Settings",
    );
  });

  for (const kitty of [false, true]) {
    for (const platform of ["macos", "linux"] as const) {
      test(`shows ctrl+r for refresh on ${platform} ${kitty ? "with" : "without"} the Kitty keyboard protocol`, async () => {
        const { setup } = await mountApp(mount, {
          host: { platform, super: kitty ? "supported" : "unknown" },
          renderer: { kittyKeyboard: kitty, width: 80 },
        });
        const footer = footerOf(await step(setup));
        expect(footer).toContain("ctrl+r Refresh");
        expect(footer).toContain("ctrl+k Commands");
        expect(footer).not.toContain("cmd+");
      });
    }
  }

  test("shows a super key where the terminal reports it and does not keep the letter", async () => {
    const commands = [
      { id: "app.save", title: "Save", layer: "global", keys: ["mod+s"], run: () => {} },
    ] as const;
    const reported = await mountApp(mount, {
      host: { platform: "macos", super: "supported" },
      commands,
    });
    expect(footerOf(await step(reported.setup))).toBe("cmd+s Save");
    const unreported = await mountApp(mount, { host: { platform: "macos" }, commands });
    expect(footerOf(await step(unreported.setup))).toBe("ctrl+s Save");
  });

  test("a group with an essential command is kept as long as the essential hints", async () => {
    const commands: CommandSpec[] = [
      {
        id: "test.first",
        title: "First",
        layer: "global",
        keys: ["a"],
        footer: { group: "pair", title: "Pair" },
        run: () => {},
      },
      {
        id: "test.second",
        title: "Second",
        layer: "global",
        keys: ["b"],
        footer: { group: "pair", title: "Pair", essential: true },
        run: () => {},
      },
    ];
    const { setup, keymap } = await mountApp(mount, { commands, renderer: { width: 12 } });
    const frame = await step(setup);
    expect(footerHints(keymap).find((hint) => hint.title === "Pair")).toEqual({
      key: "ab",
      title: "Pair",
      keep: 3,
    });
    expect(footerOf(frame)).toBe("ab Pair");
  });

  test("ranks each layer by the priority it was registered with, not by its kind", async () => {
    const { setup } = await mountApp(mount, {
      renderer: { width: 80 },
      children: <RankedLayers />,
    });
    expect(footerOf(await step(setup))).toStartWith("b Higher  a Lower  ");
  });
});

/** An overlay layer registered below a page layer, as a focus-within field layer sits below a field's. */
function RankedLayers() {
  const layer = (name: string, kind: string, priority: number, key: string) => ({
    priority,
    commands: [{ name, title: name, layer: kind, priority, run: () => {} }],
    bindings: [{ key, cmd: name }],
  });
  useBindings(() => layer("Lower", "overlay:lower", 15, "a"), []);
  useBindings(() => layer("Higher", "page:higher", 16, "b"), []);
  return null;
}

describe("rebinding in settings.json", () => {
  test("moves quit to another key: the old keys do nothing and the footer shows the new one", async () => {
    const { setup, ran, logLines } = await mountApp(mount, {
      settings: { keyBindings: { "app.quit": ["x"] } },
    });
    const frame = await step(setup, () => {
      setup.mockInput.pressKey("q");
      setup.mockInput.pressCtrlC();
    });
    expect(ran).toEqual([]);
    expect(footerOf(frame)).toContain("x Quit");
    expect(footerOf(frame)).not.toContain("q Quit");
    await step(setup, () => setup.mockInput.pressKey("x"));
    expect(ran).toEqual(["quit"]);
    expect(logLines()).toEqual([]);
  });

  test("a mod+ letter is bound with ctrl+ too", async () => {
    const { setup, ran, registry } = await mountApp(mount, {
      host: { platform: "macos" },
      settings: { keyBindings: { "app.refresh": ["mod+e"] } },
    });
    expect(registry.keysOf("app.refresh")).toEqual(["mod+e", "ctrl+e"]);
    await step(setup, () => setup.mockInput.pressKey("e", { ctrl: true }));
    expect(ran).toEqual(["refresh"]);
  });

  test("two commands can swap keys", async () => {
    const { setup, ran, registry } = await mountApp(mount, {
      settings: { keyBindings: { "app.quit": ["ctrl+r"], "app.refresh": ["q"] } },
    });
    expect(registry.problems).toEqual([]);
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(ran).toEqual(["refresh"]);
  });

  test("a clash shows a notice, writes a warn line and leaves the default working", async () => {
    const { setup, ran, app, logLines } = await mountApp(mount, {
      settings: { keyBindings: { "app.quit": ["ctrl+r"] } },
    });
    expect(app.getState().notice).toBe(
      "keyBindings: ctrl+r for app.quit is app.refresh's key too; app.quit keeps its keys",
    );
    expect(logLines()).toMatchObject([
      { level: "warn", event: "tui.key-binding-clash", command: "app.quit", other: "app.refresh" },
    ]);
    expect(JSON.stringify(logLines())).not.toContain("ctrl+r");
    await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(ran).toEqual(["refresh"]);
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(ran).toEqual(["refresh", "quit"]);
  });

  test("an unknown command and a string that is not one key are reported, and the defaults stay", async () => {
    const { setup, ran, app, logLines } = await mountApp(mount, {
      settings: { keyBindings: { "app.qiut": ["x"], "app.quit": ["cmd+q"] } },
    });
    expect(app.getState().notice).toBe(
      "keyBindings: there is no command app.qiut (1 more in the log)",
    );
    expect(logLines()).toMatchObject([
      { level: "warn", event: "tui.key-binding-unknown-command", command: "app.qiut" },
      { level: "warn", event: "tui.key-binding-not-a-key", command: "app.quit" },
    ]);
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(ran).toEqual(["quit"]);
  });

  test("an unknown command that is not an id's form is logged with no command", async () => {
    const { logLines } = await mountApp(mount, {
      settings: { keyBindings: { "my secret note": ["x"], "app.secret note": ["y"] } },
    });
    const lines = logLines();
    expect(lines).toMatchObject([
      { level: "warn", event: "tui.key-binding-unknown-command" },
      { level: "warn", event: "tui.key-binding-unknown-command" },
    ]);
    for (const line of lines) expect(line).not.toHaveProperty("command");
    expect(JSON.stringify(lines)).not.toContain("secret");
  });

  test("a key-binding problem does not overwrite an existing project notice", async () => {
    const home = freshHome();
    const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
    const existing = createAppStore({ log, env: { HACOPA_HOME: home } });
    existing.actions.showNotice("project notice stays", "error");
    const { app, logLines } = await mountApp(mount, {
      app: existing,
      settings: { keyBindings: { "app.quit": ["ctrl+r"] } },
    });
    expect(app.getState().notice).toBe("project notice stays");
    expect(logLines()).toMatchObject([
      { level: "warn", event: "tui.key-binding-clash", command: "app.quit", other: "app.refresh" },
    ]);
  });

  test("a settings file that does not read leaves the default keys and adds no line of its own", async () => {
    const { setup, ran, logLines } = await mountApp(mount, { settings: { colour: "red" } });
    const events = logLines().map((line) => String(line.event));
    expect(events.filter((event) => event.startsWith("tui.key-binding"))).toEqual([]);
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(ran).toEqual(["quit"]);
  });
});
