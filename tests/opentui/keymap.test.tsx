import { describe, expect, test } from "bun:test";
import type {
  BoxRenderable,
  CliRenderer,
  InputRenderable,
  KeyEvent,
  Renderable,
} from "@opentui/core";
import { type HostMetadata, Keymap } from "@opentui/keymap";
import { registerDefaultKeys, registerModBindings } from "@opentui/keymap/addons";
import { createDefaultOpenTuiKeymap, createOpenTuiKeymapHost } from "@opentui/keymap/opentui";
import { KeymapProvider, useBindings } from "@opentui/keymap/react";
import { useRenderer } from "@opentui/react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { renderersPerTest, type Setup, step } from "./harness.ts";

const mount = renderersPerTest();

let keymap: Keymap<Renderable, KeyEvent> | undefined;

function WithKeymap({ children }: { children: ReactNode }) {
  const renderer = useRenderer();
  const created = useMemo(() => createDefaultOpenTuiKeymap(renderer), [renderer]);
  keymap = created;
  return <KeymapProvider keymap={created}>{children}</KeymapProvider>;
}

function currentKeymap(): Keymap<Renderable, KeyEvent> {
  if (keymap === undefined) throw new Error("no keymap mounted");
  return keymap;
}

function GlobalCommands({ ran, gated }: { ran: string[]; gated: boolean }) {
  const renderer = useRenderer();
  useBindings(
    () => ({
      ...(gated ? { enabled: () => renderer.currentFocusedEditor === null } : {}),
      commands: [
        { name: "app.quit", title: "Quit", run: () => void ran.push("quit") },
        { name: "app.refresh", title: "Refresh", run: () => void ran.push("refresh") },
      ],
      bindings: [
        { key: "q", cmd: "app.quit" },
        { key: "r", cmd: "app.refresh" },
        { key: "ctrl+r", cmd: "app.refresh" },
      ],
    }),
    [gated],
  );
  return null;
}

function Form({ ran, gated, focused }: { ran: string[]; gated: boolean; focused: boolean }) {
  const [value, setValue] = useState("");
  return (
    <box>
      <GlobalCommands ran={ran} gated={gated} />
      <input focused={focused} value={value} onInput={setValue} />
      <text content={`value=${value}`} />
    </box>
  );
}

function SaveField({ ran, focus }: { ran: string[]; focus: { set: (focused: boolean) => void } }) {
  const [focused, setFocused] = useState(true);
  focus.set = setFocused;
  const target = useRef<InputRenderable | null>(null);
  useBindings(() => ({
    targetRef: target,
    targetMode: "focus",
    bindings: [{ key: "ctrl+s", cmd: () => void ran.push("save") }],
  }));
  return <input ref={target} focused={focused} />;
}

async function typeQR(setup: Setup): Promise<string> {
  return step(setup, () => {
    setup.mockInput.pressKey("q");
    setup.mockInput.pressKey("r");
  });
}

describe("keymap layers and a focused input", () => {
  test("a global layer takes letters from a focused input unless it is gated", async () => {
    const ran: string[] = [];
    const setup = await mount(
      <WithKeymap>
        <Form ran={ran} gated={false} focused />
      </WithKeymap>,
    );
    const frame = await typeQR(setup);
    expect(ran).toEqual(["quit", "refresh"]);
    expect(frame).toMatch(/value=\s*$/m);
  });

  test("a layer enabled only while no editor has focus lets the input take the letters", async () => {
    const ran: string[] = [];
    const setup = await mount(
      <WithKeymap>
        <Form ran={ran} gated focused />
      </WithKeymap>,
    );
    const frame = await typeQR(setup);
    expect(ran).toEqual([]);
    expect(frame).toContain("value=qr");
  });

  test("the gated layer runs its commands when no field has focus", async () => {
    const ran: string[] = [];
    const setup = await mount(
      <WithKeymap>
        <Form ran={ran} gated focused={false} />
      </WithKeymap>,
    );
    await typeQR(setup);
    expect(ran).toEqual(["quit", "refresh"]);
  });

  test("a modified key in the gated layer is also off while the input has focus", async () => {
    const ran: string[] = [];
    const setup = await mount(
      <WithKeymap>
        <Form ran={ran} gated focused />
      </WithKeymap>,
    );
    await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(ran).toEqual([]);
  });

  test("a layer that targets the input with focus mode is active only while it has focus", async () => {
    const ran: string[] = [];
    const focus: { set: (focused: boolean) => void } = { set: () => {} };
    const setup = await mount(
      <WithKeymap>
        <SaveField ran={ran} focus={focus} />
      </WithKeymap>,
    );
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(ran).toEqual(["save"]);

    await step(setup, () => focus.set(false));
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(ran).toEqual(["save"]);
  });

  test("a focus-within layer is active while focus is anywhere inside its target, under a focus layer of higher priority", async () => {
    const ran: string[] = [];
    const focus: { set: (focused: number) => void } = { set: () => {} };
    const setup = await mount(
      <WithKeymap>
        <WithinForm ran={ran} focus={focus} />
      </WithKeymap>,
    );
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => focus.set(1));
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => focus.set(2));
    await step(setup, () => setup.mockInput.pressTab());
    expect(ran).toEqual(["form tab", "form enter", "form tab", "field enter"]);
  });
});

/** Two inputs inside a form box, and one outside it; the second input binds enter itself. */
function WithinForm({ ran, focus }: { ran: string[]; focus: { set: (focused: number) => void } }) {
  const [focused, setFocused] = useState(0);
  focus.set = setFocused;
  const form = useRef<BoxRenderable | null>(null);
  const second = useRef<InputRenderable | null>(null);
  useBindings(() => ({
    targetRef: form,
    targetMode: "focus-within",
    priority: 25,
    bindings: [
      { key: "tab", cmd: () => void ran.push("form tab") },
      { key: "return", cmd: () => void ran.push("form enter") },
    ],
  }));
  useBindings(() => ({
    targetRef: second,
    targetMode: "focus",
    priority: 30,
    bindings: [{ key: "return", cmd: () => void ran.push("field enter") }],
  }));
  return (
    <box>
      <box ref={form}>
        <input focused={focused === 0} />
        <input ref={second} focused={focused === 1} />
      </box>
      <input focused={focused === 2} />
    </box>
  );
}

function keymapOn(renderer: CliRenderer, metadata: HostMetadata): Keymap<Renderable, KeyEvent> {
  const host = createOpenTuiKeymapHost(renderer);
  const withPlatform = Object.create(host, {
    metadata: { get: () => metadata },
  }) as typeof host;
  const created = new Keymap(withPlatform);
  registerDefaultKeys(created);
  registerModBindings(created);
  return created;
}

const modifiers: HostMetadata["modifiers"] = {
  ctrl: "supported",
  shift: "supported",
  meta: "supported",
  super: "supported",
  hyper: "supported",
};

describe("mod+ bindings", () => {
  test("mod resolves to the host's primary modifier", async () => {
    const setup = await mount(<box />, { kittyKeyboard: true });
    const cases = [
      { platform: "macos", primaryModifier: "super", expected: "super+r" },
      { platform: "linux", primaryModifier: "ctrl", expected: "ctrl+r" },
      { platform: "windows", primaryModifier: "ctrl", expected: "ctrl+r" },
      { platform: "unknown", primaryModifier: "unknown", expected: "ctrl+r" },
    ] as const;
    for (const { platform, primaryModifier, expected } of cases) {
      const map = keymapOn(setup.renderer, { platform, primaryModifier, modifiers });
      const ran: string[] = [];
      const off = map.registerLayer({
        commands: [{ name: "refresh", run: () => void ran.push("refresh") }],
        bindings: [{ key: "mod+r", cmd: "refresh" }],
      });
      const bindings = map.getCommandBindings({ commands: ["refresh"] }).get("refresh") ?? [];
      const strokes = bindings.map((binding) => map.formatKey(binding.sequence[0]?.stroke ?? ""));
      expect({ platform, strokes }).toEqual({ platform, strokes: [expected] });

      const [modifier] = expected.split("+");
      await step(setup, () =>
        setup.mockInput.pressKey("r", modifier === "super" ? { super: true } : { ctrl: true }),
      );
      expect({ platform, ran }).toEqual({ platform, ran: ["refresh"] });
      off();
    }
  });

  test("the default OpenTUI keymap takes the platform from the running process", async () => {
    const setup = await mount(<box />);
    const map = createDefaultOpenTuiKeymap(setup.renderer);
    const expected = process.platform === "darwin" ? "super" : "ctrl";
    expect(map.getHostMetadata().primaryModifier).toBe(expected);
  });

  test("super is reported as unknown without the Kitty keyboard protocol", async () => {
    const setup = await mount(<box />);
    const map = createDefaultOpenTuiKeymap(setup.renderer);
    expect(map.getHostMetadata().modifiers.super).toBe("unknown");
  });
});

describe("the command registry", () => {
  test("lists every command with its title and bindings", async () => {
    const ran: string[] = [];
    await mount(
      <WithKeymap>
        <GlobalCommands ran={ran} gated={false} />
      </WithKeymap>,
    );
    const map = currentKeymap();
    const entries = map.getCommandEntries({ visibility: "registered" });
    const listed = entries.map((entry) => ({
      name: entry.command.name,
      title: entry.command.title,
      keys: entry.bindings.map((binding) =>
        binding.sequence.map((part) => map.formatKey(part.stroke)).join(" "),
      ),
    }));
    expect(listed).toEqual([
      { name: "app.quit", title: "Quit", keys: ["q"] },
      { name: "app.refresh", title: "Refresh", keys: ["r", "ctrl+r"] },
    ]);
  });

  test("runCommand runs a registered command by name", async () => {
    const ran: string[] = [];
    await mount(
      <WithKeymap>
        <GlobalCommands ran={ran} gated={false} />
      </WithKeymap>,
    );
    expect(currentKeymap().runCommand("app.refresh").ok).toBe(true);
    expect(ran).toEqual(["refresh"]);
  });
});
