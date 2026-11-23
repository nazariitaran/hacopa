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
 * The key a hint shows: the first binding that no higher layer has taken, passing over a `super`
 * one where the terminal does not report the command key or keeps that letter, unless it is the
 * only one left.
 */
export function hintKey(
  keymap: AppKeymap,
  entry: AppEntry,
  taken: ReadonlySet<string> = new Set(),
): string | undefined {
  const superReported = keymap.getHostMetadata().modifiers.super === "supported";
  const bindings = entry.bindings.filter(
    (binding) => binding.sequence.length > 0 && !taken.has(matchOf(binding)),
  );
  const shown = bindings.find((binding) => !hidesSuper(binding, superReported)) ?? bindings[0];
  return shown?.sequence.map((part) => keymap.formatKey(part.stroke)).join(" ");
}

/** The commands of the active layers, each with its hint key; the top layer first. */
export function footerHints(keymap: AppKeymap): { key: string; title: string }[] {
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
  const hints: { key: string; title: string }[] = [];
  const taken = new Set<string>();
  for (const entry of entries) {
    const key = hintKey(keymap, entry, taken);
    const { title } = entry.command;
    if (key !== undefined && typeof title === "string") hints.push({ key, title });
    for (const binding of entry.bindings) taken.add(matchOf(binding));
  }
  return hints;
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
