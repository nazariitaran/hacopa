import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { InputRenderable } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import type { ReactiveMatcher } from "@opentui/keymap";
import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui";
import { useRef, useState } from "react";
import { createLogger } from "../../../src/log/logger.ts";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import { type AppKeymap, createKeymap } from "../../../src/tui/commands/keymap.ts";
import { useCommandLayer } from "../../../src/tui/commands/layers.tsx";
import {
  type CommandSpec,
  createCommandRegistry,
  type LayerId,
} from "../../../src/tui/commands/registry.ts";
import { captureConsole } from "../../../src/tui/console.ts";
import { ErrorBoundary } from "../../../src/tui/error-boundary.tsx";
import { freshHome } from "../../workspace.ts";
import { mountPerTest, step } from "../render.ts";
import { footerOf, mountApp } from "./harness.tsx";

const mount = mountPerTest();

let restoreConsole = () => {};
afterEach(() => {
  restoreConsole();
  restoreConsole = () => {};
});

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
        {
          "id": "palette.open",
          "keys": [
            "super+k",
            "ctrl+k",
          ],
          "layer": "global",
          "title": "Commands",
        },
        {
          "id": "help.open",
          "keys": [
            "?",
          ],
          "layer": "global",
          "title": "Help",
        },
        {
          "id": "help.syntax",
          "keys": [],
          "layer": "global",
          "title": "Syntax reference",
        },
        {
          "id": "page.tickets",
          "keys": [
            "shift+t",
          ],
          "layer": "global",
          "title": "Tickets",
        },
        {
          "id": "page.milestones",
          "keys": [
            "shift+m",
          ],
          "layer": "global",
          "title": "Milestones",
        },
        {
          "id": "page.plans",
          "keys": [
            "shift+p",
          ],
          "layer": "global",
          "title": "Plans",
        },
        {
          "id": "page.docs",
          "keys": [
            "shift+d",
          ],
          "layer": "global",
          "title": "Docs",
        },
        {
          "id": "page.inbox",
          "keys": [
            "shift+i",
          ],
          "layer": "global",
          "title": "Inbox",
        },
        {
          "id": "app.settings",
          "keys": [
            ",",
          ],
          "layer": "global",
          "title": "Settings",
        },
        {
          "id": "selection.copy",
          "keys": [
            "super+c",
            "ctrl+c",
          ],
          "layer": "page:selection",
          "title": "Copy",
        },
        {
          "id": "screen.back",
          "keys": [
            "escape",
          ],
          "layer": "stack",
          "title": "Back",
        },
      ]
    `);
  });

  test("on Linux, where mod+r is ctrl+r", async () => {
    const { keymap } = await mountApp(mount, { host: { platform: "linux" } });
    expect(listed(keymap).map(({ id, keys }) => ({ id, keys }))).toEqual([
      { id: "app.quit", keys: ["q", "ctrl+c"] },
      { id: "app.refresh", keys: ["ctrl+r"] },
      { id: "palette.open", keys: ["ctrl+k"] },
      { id: "help.open", keys: ["?"] },
      { id: "help.syntax", keys: [] },
      { id: "page.tickets", keys: ["shift+t"] },
      { id: "page.milestones", keys: ["shift+m"] },
      { id: "page.plans", keys: ["shift+p"] },
      { id: "page.docs", keys: ["shift+d"] },
      { id: "page.inbox", keys: ["shift+i"] },
      { id: "app.settings", keys: [","] },
      { id: "selection.copy", keys: ["ctrl+c"] },
      { id: "screen.back", keys: ["escape"] },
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

  test("gives a mod+ letter its ctrl+ partner wherever mod stands, and only then", async () => {
    const setup = await mount(<box />);
    const keymap = createKeymap(setup.renderer, { platform: "macos" });
    const cases: [string, string[]][] = [
      ["mod+r", ["mod+r", "ctrl+r"]],
      ["shift+mod+r", ["shift+mod+r", "shift+ctrl+r"]],
      ["mod+ctrl+r", ["mod+ctrl+r"]],
      ["mod+left", ["mod+left"]],
      ["ctrl+r", ["ctrl+r"]],
    ];
    for (const [key, expected] of cases) {
      const registry = createCommandRegistry({
        commands: APP_COMMANDS,
        keyBindings: { "app.refresh": [key] },
        keymap,
      });
      expect({ key, keys: registry.keysOf("app.refresh") }).toEqual({ key, keys: expected });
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

/** The test commands that ran, in order; quit and refresh go to the harness's `ran`. */
let handled: string[] = [];
beforeEach(() => {
  handled = [];
});

function testCommand(id: string, title: string, layer: LayerId, key: string): CommandSpec {
  return { id, title, layer, keys: [key], run: () => void handled.push(id) };
}

const LAYERED: CommandSpec[] = [
  ...APP_COMMANDS,
  testCommand("test.page", "Page", "page:test", "q"),
  testCommand("test.overlay", "Overlay", "overlay:test", "q"),
  testCommand("test.save", "Save", "field:test", "ctrl+s"),
  testCommand("test.cancel", "Cancel", "field:test", "escape"),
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

function Overlay() {
  useCommandLayer("overlay:test");
  return null;
}

function SaveField({ focused }: { focused: boolean }) {
  const target = useRef<InputRenderable | null>(null);
  useCommandLayer("field:test", { target });
  return <input ref={target} focused={focused} />;
}

function NoTarget() {
  useCommandLayer("field:test", {} as never);
  return null;
}

function TypedField() {
  const [value, setValue] = useState("");
  return (
    <box>
      <input focused value={value} onInput={setValue} />
      <text content={`value=${value}`} />
    </box>
  );
}

describe("layers", () => {
  test("a page layer takes a key from the global one, in the footer too", async () => {
    const { setup, registry, ran } = await mountApp(mount, {
      commands: LAYERED,
      renderer: { width: 60 },
      children: <Page />,
    });
    expect(registry.problems).toEqual([]);
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(handled).toEqual(["test.page"]);
    expect(ran).toEqual([]);
    expect(footerOf(setup.captureCharFrame())).toBe("q Page  ? Help  ctrl+k Commands  ctrl+c Quit");
  });

  test("a layer that is not on top gives its keys back and leaves the footer", async () => {
    const active = switchable(true);
    const { setup, ran } = await mountApp(mount, {
      commands: LAYERED,
      children: <Page active={active} />,
    });
    await step(setup, () => active.set(false));
    expect(footerOf(await step(setup))).toBe("? Help  ctrl+k Commands  q Quit");
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(handled).toEqual([]);
    expect(ran).toEqual(["quit"]);

    await step(setup, () => active.set(true));
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(handled).toEqual(["test.page"]);
    expect(ran).toEqual(["quit"]);
  });

  test("an overlay layer takes a key from the page below", async () => {
    const { setup, ran } = await mountApp(mount, {
      commands: LAYERED,
      renderer: { width: 60 },
      children: (
        <>
          <Page />
          <Overlay />
        </>
      ),
    });
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(handled).toEqual(["test.overlay"]);
    expect(ran).toEqual([]);
    expect(footerOf(setup.captureCharFrame())).toBe(
      "q Overlay  ? Help  ctrl+k Commands  ctrl+c Quit",
    );
  });

  test("an overlay layer is off while a field has focus, so the field gets the letter", async () => {
    const { setup, ran } = await mountApp(mount, {
      commands: LAYERED,
      children: (
        <>
          <Overlay />
          <TypedField />
        </>
      ),
    });
    const frame = await step(setup, () => setup.mockInput.pressKey("q"));
    expect(frame).toContain("value=q");
    expect(handled).toEqual([]);
    expect(ran).toEqual([]);
  });

  test("a field layer runs only while its field has focus", async () => {
    const focused = await mountApp(mount, {
      commands: LAYERED,
      children: <SaveField focused />,
    });
    await step(focused.setup, () => focused.setup.mockInput.pressKey("s", { ctrl: true }));
    expect(handled).toEqual(["test.save"]);
    expect(footerOf(focused.setup.captureCharFrame())).toBe("ctrl+s Save  esc Cancel");

    handled = [];
    const blurred = await mountApp(mount, {
      commands: LAYERED,
      children: <SaveField focused={false} />,
    });
    await step(blurred.setup, () => blurred.setup.mockInput.pressKey("s", { ctrl: true }));
    expect(handled).toEqual([]);
  });

  test("a field layer with no field is refused", async () => {
    restoreConsole = captureConsole(createLogger({ folder: freshHome(), front: "tui" }));
    const errors: unknown[] = [];
    await mountApp(mount, {
      commands: LAYERED,
      children: (
        <ErrorBoundary onError={(error) => errors.push(error)}>
          <NoTarget />
        </ErrorBoundary>
      ),
    });
    expect(String(errors[0])).toContain("the command layer field:test has no target field");
  });

  test("escape reaches a field layer once the clock passes 20 ms", async () => {
    const clock = new ManualClock();
    const { setup } = await mountApp(mount, {
      commands: LAYERED,
      renderer: { clock },
      children: <SaveField focused />,
    });
    await step(setup, () => setup.mockInput.pressEscape());
    expect(handled).toEqual([]);
    await step(setup, () => clock.advance(20));
    expect(handled).toEqual(["test.cancel"]);
  });
});
