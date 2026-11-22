import { describe, expect, test } from "bun:test";
import type { InputRenderable } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import type { ReactiveMatcher } from "@opentui/keymap";
import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui";
import { useRef } from "react";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import { type AppKeymap, createKeymap } from "../../../src/tui/commands/keymap.ts";
import { useCommandLayer } from "../../../src/tui/commands/layers.tsx";
import { type CommandSpec, createCommandRegistry } from "../../../src/tui/commands/registry.ts";
import { mountPerTest, step } from "../render.ts";
import { footerOf, mountApp } from "./harness.tsx";

const mount = mountPerTest();

function listed(keymap: AppKeymap) {
  return keymap.getCommandEntries({ visibility: "registered" }).map((entry) => ({
    id: entry.command.name,
    title: entry.command.title,
    layer: entry.command.layer,
    keys: entry.bindings.map((binding) =>
      binding.sequence.map((part) => keymap.formatKey(part.stroke)).join(" "),
    ),
  }));
}

describe("the registry", () => {
  test("lists every command with its layer and current bindings, on macOS", async () => {
    const { keymap } = await mountApp(mount, { host: { platform: "macos" } });
    expect(listed(keymap)).toMatchInlineSnapshot(`
      [
        {
          "id": "app.quit",
          "keys": [
            "q",
            "ctrl+c",
          ],
          "layer": "global",
          "title": "Quit",
        },
        {
          "id": "app.refresh",
          "keys": [
            "super+r",
            "ctrl+r",
          ],
          "layer": "global",
          "title": "Refresh",
        },
      ]
    `);
  });

  test("on Linux, where mod+r is ctrl+r", async () => {
    const { keymap } = await mountApp(mount, { host: { platform: "linux" } });
    expect(listed(keymap).map(({ id, keys }) => ({ id, keys }))).toEqual([
      { id: "app.quit", keys: ["q", "ctrl+c"] },
      { id: "app.refresh", keys: ["ctrl+r"] },
    ]);
  });

  test("lists a rebound command with its new keys", async () => {
    const { keymap } = await mountApp(mount, {
      host: { platform: "macos" },
      settings: { keyBindings: { "app.quit": ["ctrl+q", "x"] } },
    });
    expect(listed(keymap)[0]?.keys).toEqual(["ctrl+q", "x"]);
  });

  describe("refuses a command", () => {
    const quit = APP_COMMANDS[0] as CommandSpec;
    const cases: [string, CommandSpec[], string][] = [
      ["with no title", [{ ...quit, title: "" }], "app.quit has no title"],
      ["with a blank title", [{ ...quit, title: "  " }], "app.quit has no title"],
      ["with an id that is not dotted", [{ ...quit, id: "quit" }], "is not a dotted lower-case id"],
      ["with no layer", [{ ...quit, layer: "screen" as "global" }], "app.quit has no layer"],
      ["registered twice", [quit, quit], "app.quit is registered twice"],
      ["with a key that is not one key", [{ ...quit, keys: ["esc"] }], `"esc", which is not a key`],
      [
        "that shares a default key in its layer",
        [quit, { ...quit, id: "app.other", keys: ["q"] }],
        "app.other and app.quit share q",
      ],
    ];
    for (const [name, commands, message] of cases) {
      test(name, async () => {
        const setup = await mount(<box />);
        const keymap = createKeymap(setup.renderer);
        expect(() => createCommandRegistry({ commands, keyBindings: {}, keymap })).toThrow(message);
      });
    }
  });

  test("lets two layers share a key", async () => {
    const setup = await mount(<box />);
    const keymap = createKeymap(setup.renderer);
    const page: CommandSpec = {
      id: "test.page-q",
      title: "Page q",
      layer: "page:test",
      keys: ["q"],
      run: () => {},
    };
    const registry = createCommandRegistry({
      commands: [...APP_COMMANDS, page],
      keyBindings: {},
      keymap,
    });
    expect(registry.keysOf("test.page-q")).toEqual(["q"]);
  });
});

describe("the keymap", () => {
  test("is the default OpenTUI keymap for the running process", async () => {
    const setup = await mount(<box />);
    const ours = createKeymap(setup.renderer);
    const theirs = createDefaultOpenTuiKeymap(setup.renderer);
    expect(ours.getHostMetadata()).toEqual(theirs.getHostMetadata());
    for (const key of ["q", "ctrl+r", "shift+tab", "escape", "return", "alt+x", "?"]) {
      expect(ours.parseKeySequence(key)).toEqual(theirs.parseKeySequence(key));
    }
  });

  test("takes the platform and the command key from a test", async () => {
    const setup = await mount(<box />);
    const keymap = createKeymap(setup.renderer, { platform: "linux", super: "supported" });
    expect(keymap.getHostMetadata()).toMatchObject({
      platform: "linux",
      primaryModifier: "ctrl",
      modifiers: { super: "supported" },
    });
  });
});

const PAGE: CommandSpec[] = [
  ...APP_COMMANDS,
  { id: "test.page", title: "Page", layer: "page:test", keys: ["q"], run: (c) => c.quit() },
  { id: "test.save", title: "Save", layer: "field:test", keys: ["ctrl+s"], run: (c) => c.quit() },
  {
    id: "test.cancel",
    title: "Cancel",
    layer: "field:test",
    keys: ["escape"],
    run: (c) => c.quit(),
  },
];

function switchable(initial: boolean): ReactiveMatcher & { set(value: boolean): void } {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    set(next) {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

function Page({ active }: { active?: ReactiveMatcher }) {
  useCommandLayer("page:test", active === undefined ? {} : { active });
  return null;
}

function SaveField({ focused }: { focused: boolean }) {
  const target = useRef<InputRenderable | null>(null);
  useCommandLayer("field:test", { target });
  return <input ref={target} focused={focused} />;
}

describe("layers", () => {
  test("a page layer takes a key from the global one, in the footer too", async () => {
    const { setup, registry, ran } = await mountApp(mount, { commands: PAGE, children: <Page /> });
    expect(registry.problems).toEqual([]);
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(ran).toEqual(["quit"]);
    expect(footerOf(setup.captureCharFrame())).toBe("q Page  ctrl+c Quit  ctrl+r Refresh");
  });

  test("a layer that is not on top gives its keys back and leaves the footer", async () => {
    const active = switchable(true);
    const { setup } = await mountApp(mount, { commands: PAGE, children: <Page active={active} /> });
    expect(footerOf(await step(setup))).toBe("q Page  ctrl+c Quit  ctrl+r Refresh");
    await step(setup, () => active.set(false));
    expect(footerOf(await step(setup))).toBe("q Quit  ctrl+r Refresh");
  });

  test("a field layer runs only while its field has focus", async () => {
    const focusedRun = await mountApp(mount, { commands: PAGE, children: <SaveField focused /> });
    await step(focusedRun.setup, () => focusedRun.setup.mockInput.pressKey("s", { ctrl: true }));
    expect(focusedRun.ran).toEqual(["quit"]);
    expect(footerOf(focusedRun.setup.captureCharFrame())).toBe("ctrl+s Save  escape Cancel");

    const blurred = await mountApp(mount, {
      commands: PAGE,
      children: <SaveField focused={false} />,
    });
    await step(blurred.setup, () => blurred.setup.mockInput.pressKey("s", { ctrl: true }));
    expect(blurred.ran).toEqual([]);
  });

  test("escape reaches a field layer once the clock passes 20 ms", async () => {
    const clock = new ManualClock();
    const { setup, ran } = await mountApp(mount, {
      commands: PAGE,
      renderer: { clock },
      children: <SaveField focused />,
    });
    await step(setup, () => setup.mockInput.pressEscape());
    expect(ran).toEqual([]);
    await step(setup, () => clock.advance(20));
    expect(ran).toEqual(["quit"]);
  });
});
