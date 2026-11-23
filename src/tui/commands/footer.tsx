import { CliRenderEvents, type KeyEvent, type Renderable } from "@opentui/core";
import type { ActiveBinding, CommandEntry } from "@opentui/keymap";
import { useKeymap } from "@opentui/keymap/react";
import { useRenderer } from "@opentui/react";
import { useLayoutEffect, useMemo, useReducer } from "react";
import { useColours } from "../theme.tsx";
import { Line } from "../widgets/text.tsx";
import type { AppKeymap } from "./keymap.ts";
import { LAYER_PRIORITY } from "./layers.tsx";
import { type LayerId, layerKind } from "./registry.ts";

type AppEntry = CommandEntry<Renderable, KeyEvent>;

/** Rex, tmux and Terminal.app keep `cmd+` these letters, so their hints show the `ctrl+` key. */
const TERMINAL_KEEPS = new Set(["r", "k"]);

function hidesSuper(binding: ActiveBinding<Renderable, KeyEvent>, superReported: boolean): boolean {
  return binding.sequence.some(
    (part) => part.stroke.super && (!superReported || TERMINAL_KEEPS.has(part.stroke.name)),
  );
}

function matchOf(binding: ActiveBinding<Renderable, KeyEvent>): string {
  return binding.sequence.map((part) => part.match).join(" ");
}

/**
 * The keys a command shows: its bindings that no higher layer has taken, passing over a `super` one
 * where the terminal does not report the command key or keeps that letter, unless only such a one is
 * left. The first is the hint.
 */
export function shownKeys(
  keymap: AppKeymap,
  entry: AppEntry,
  taken: ReadonlySet<string> = new Set(),
): string[] {
  const superReported = keymap.getHostMetadata().modifiers.super === "supported";
  const bindings = entry.bindings.filter(
    (binding) => binding.sequence.length > 0 && !taken.has(matchOf(binding)),
  );
  const shown = bindings.filter((binding) => !hidesSuper(binding, superReported));
  const keys = (shown.length > 0 ? shown : bindings.slice(0, 1)).map((binding) =>
    binding.sequence.map((part) => keymap.formatKey(part.stroke)).join(" "),
  );
  return [...new Set(keys)];
}

/** A command of an active layer, with the keys that run it now. */
export interface ActiveCommand {
  readonly id: string;
  readonly title: string;
  readonly keys: readonly string[];
  /** The priority its layer was registered with. */
  readonly priority: number;
}

/** The commands of the active layers, the top layer first, each with the keys no higher layer took. */
export function activeCommands(keymap: AppKeymap): ActiveCommand[] {
  // The priority its layer was registered with: a focus-within layer ranks below the other fields.
  const priority = (entry: AppEntry) => {
    const { layer, priority: registered } = entry.command;
    if (typeof registered === "number") return registered;
    if (typeof layer !== "string") return 0;
    const kind = layerKind(layer as LayerId);
    return Object.hasOwn(LAYER_PRIORITY, kind) ? LAYER_PRIORITY[kind] : 0;
  };
  const entries = [...keymap.getCommandEntries({ visibility: "active" })].sort(
    (a, b) => priority(b) - priority(a),
  );
  const commands: ActiveCommand[] = [];
  const taken = new Set<string>();
  for (const entry of entries) {
    const { name, title } = entry.command;
    const keys = shownKeys(keymap, entry, taken);
    if (typeof title === "string")
      commands.push({ id: name, title, keys, priority: priority(entry) });
    for (const binding of entry.bindings) taken.add(matchOf(binding));
  }
  return commands;
}

/** The commands of the active layers that have a key, each with its hint; the top layer first. */
export function footerHints(keymap: AppKeymap): { key: string; title: string }[] {
  return activeCommands(keymap).flatMap(({ keys, title }) => {
    const [key] = keys;
    return key === undefined ? [] : [{ key, title }];
  });
}

/** Changes when the active layers or what the terminal reports change. */
function useKeymapVersion(keymap: AppKeymap): number {
  const renderer = useRenderer();
  const [version, bump] = useReducer((value: number) => value + 1, 0);
  useLayoutEffect(() => {
    const off = keymap.on("state", bump);
    renderer.on(CliRenderEvents.CAPABILITIES, bump);
    return () => {
      off();
      renderer.off(CliRenderEvents.CAPABILITIES, bump);
    };
  }, [keymap, renderer]);
  return version;
}

export function Footer() {
  const keymap = useKeymap();
  const colours = useColours();
  const version = useKeymapVersion(keymap);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version stands for the keymap's state.
  const text = useMemo(
    () =>
      footerHints(keymap)
        .map(({ key, title }) => `${key} ${title}`)
        .join("  "),
    [keymap, version],
  );
  return (
    <box flexShrink={0} height={1}>
      <Line fg={colours.mutedText}>{text}</Line>
    </box>
  );
}
