import { CliRenderEvents, type KeyEvent, type Renderable } from "@opentui/core";
import type { ActiveBinding, CommandEntry, HostPlatform, KeyStrokeInput } from "@opentui/keymap";
import { useKeymap } from "@opentui/keymap/react";
import { useRenderer } from "@opentui/react";
import { useLayoutEffect, useMemo, useReducer, useSyncExternalStore } from "react";
import { useAppState } from "../shell/app-slot.tsx";
import { useColours } from "../theme.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { PartsLine } from "../widgets/text.tsx";
import { availabilityVersion, subscribeAvailability } from "./availability.ts";
import { formatKey, formatKeyGroup } from "./key-format.ts";
import type { AppKeymap } from "./keymap.ts";
import { LAYER_PRIORITY, useCommandContext } from "./layers.tsx";
import {
  type CommandContext,
  type FooterPlace,
  type FooterSpec,
  type LayerId,
  layerKind,
} from "./registry.ts";

type AppEntry = CommandEntry<Renderable, KeyEvent>;

/** Rex, tmux and Terminal.app keep `cmd+` these letters, so their hints show the `ctrl+` key. */
export const TERMINAL_KEEPS: ReadonlySet<string> = new Set(["r", "k", "f"]);

function hidesSuper(binding: ActiveBinding<Renderable, KeyEvent>, superReported: boolean): boolean {
  return binding.sequence.some(
    (part) => part.stroke.super && (!superReported || TERMINAL_KEEPS.has(part.stroke.name)),
  );
}

function matchOf(binding: ActiveBinding<Renderable, KeyEvent>): string {
  return binding.sequence.map((part) => part.match).join(" ");
}

type Sequence = readonly KeyStrokeInput[];

/** The key sequences a command shows, as `shownKeys` gives them, each once. */
function shownSequences(
  keymap: AppKeymap,
  entry: AppEntry,
  taken: ReadonlySet<string>,
): { key: string; sequence: Sequence }[] {
  const { platform, modifiers } = keymap.getHostMetadata();
  const superReported = modifiers.super === "supported";
  const bindings = entry.bindings.filter(
    (binding) => binding.sequence.length > 0 && !taken.has(matchOf(binding)),
  );
  const shown = bindings.filter((binding) => !hidesSuper(binding, superReported));
  const keys = new Map<string, Sequence>();
  for (const binding of shown.length > 0 ? shown : bindings.slice(0, 1)) {
    const sequence = binding.sequence.map((part) => part.stroke);
    const key = sequence.map((stroke) => formatKey(stroke, platform)).join(" ");
    if (!keys.has(key)) keys.set(key, sequence);
  }
  return [...keys].map(([key, sequence]) => ({ key, sequence }));
}

/**
 * The keys a command shows, in the forms of `formatKey`: its bindings that no higher layer has
 * taken, passing over a `super` one where the terminal does not report the command key or keeps that
 * letter, unless only such a one is left. The first is the hint.
 */
export function shownKeys(
  keymap: AppKeymap,
  entry: AppEntry,
  taken: ReadonlySet<string> = new Set(),
): string[] {
  return shownSequences(keymap, entry, taken).map(({ key }) => key);
}

/** A command of an active layer, with the keys that run it now. */
export interface ActiveCommand {
  readonly id: string;
  readonly title: string;
  readonly keys: readonly string[];
  /** The key sequence of each of `keys`. */
  readonly sequences: readonly Sequence[];
  /** It has keys, and a higher layer took every one, so no key runs it now. */
  readonly keysTaken: boolean;
  /** The priority its layer was registered with. */
  readonly priority: number;
  readonly layer: LayerId | undefined;
  readonly footer: FooterSpec | undefined;
}

/**
 * The commands of the active layers, the top layer first, each with the keys no higher layer took.
 * A command that is not `available` takes no key from a lower one: its run passes the key on.
 */
export function activeCommands(
  keymap: AppKeymap,
  available: (id: string) => boolean = () => true,
): ActiveCommand[] {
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
    const { name, title, layer, footer } = entry.command;
    const shown = shownSequences(keymap, entry, taken);
    if (typeof title === "string")
      commands.push({
        id: name,
        title,
        keys: shown.map(({ key }) => key),
        sequences: shown.map(({ sequence }) => sequence),
        keysTaken:
          shown.length === 0 && entry.bindings.some((binding) => binding.sequence.length > 0),
        priority: priority(entry),
        layer: typeof layer === "string" ? (layer as LayerId) : undefined,
        footer: footer as FooterSpec | undefined,
      });
    if (!available(name)) continue;
    for (const binding of entry.bindings) taken.add(matchOf(binding));
  }
  return commands;
}

/** One hint of the footer. */
export interface FooterHint {
  readonly key: string;
  readonly title: string;
  /** A hint with a lower one is left out first when the footer is too narrow. */
  readonly keep: number;
}

type HintPlace = FooterPlace | "global";

const PLACES: readonly HintPlace[] = ["move", "action", "edit", "view", "global"];

/**
 * The moves and the essential hints stay longest, then the actions, then the editing and view keys;
 * the global keys go first.
 */
const KEEP: Readonly<Record<HintPlace, number>> = {
  move: 3,
  action: 2,
  edit: 1,
  view: 1,
  global: 0,
};

/**
 * The order of the actions' hints by title, the same on every page: what `enter` does first, then
 * saving, the actions on the thing under the cursor, deleting, then leaving and moving focus, then
 * the rarely used actions, which a narrow footer leaves out first. A title not here comes after
 * these, by its layer and `order`. A title given as a function ranks by the command's own title.
 */
export const HINT_ORDER: readonly string[] = [
  "Open",
  "Choose",
  "Toggle",
  "Open or toggle",
  "Collapse all",
  "Expand all",
  "Press button",
  "Save",
  "Post",
  "New",
  "Add",
  "Folder",
  "Edit",
  "Description",
  "Source",
  "Comment",
  "Reply",
  "Status",
  "Start",
  "Rename",
  "Move",
  "Reorder",
  "Filter",
  "Sort",
  "Reverse",
  "Select",
  "Done",
  "Next thread",
  "Resolve",
  "Read",
  "Unread",
  "Remove",
  "Clear trace",
  "Clear focus",
  "Delete",
  "Delete thread",
  "Delete comment",
  "Cancel",
  "Back",
  "Close",
  "Next",
  "Previous",
  "Archive",
  "Unarchive",
  "Full",
];

function rankOf(command: ActiveCommand, place: HintPlace): number {
  if (place !== "action") return 0;
  const footer = command.footer === "hide" ? undefined : command.footer;
  const title = typeof footer?.title === "string" ? footer.title : command.title;
  const rank = HINT_ORDER.indexOf(title);
  return rank === -1 ? HINT_ORDER.length : rank;
}

interface Shown {
  readonly place: HintPlace;
  /** A group keeps its most kept member's. */
  keep: number;
  readonly group: string | undefined;
  readonly title: string;
  readonly sequences: Sequence[];
}

function hintKey(sequences: readonly Sequence[], platform: HostPlatform): string {
  const strokes = sequences.flatMap((sequence) => (sequence.length === 1 ? sequence : []));
  if (strokes.length === sequences.length) return formatKeyGroup(strokes, platform);
  return sequences
    .map((sequence) => sequence.map((stroke) => formatKey(stroke, platform)).join(" "))
    .join("/");
}

/**
 * The footer's hints: the moves, the actions, the editing keys, the view keys, then the global keys;
 * the actions by `HINT_ORDER`, then each place by the top layer first, then by the commands' `order`, an order or
 * a title that is a function read with `context`. A command's first key is its hint, and a group's
 * commands share one, with the keys of every member a higher layer left it, so a group shows the
 * same keys wherever its cursor is. A hidden command, one with no key, one whose `when` is false and
 * a group none of whose members is `available` show none.
 */
export function footerHints(
  keymap: AppKeymap,
  available: (id: string) => boolean = () => true,
  context?: CommandContext,
): FooterHint[] {
  const platform = keymap.getHostMetadata().platform;
  const commands = activeCommands(keymap, available).flatMap((command, index) => {
    const { footer, sequences, layer } = command;
    const [sequence] = sequences;
    if (footer === "hide" || sequence === undefined) return [];
    if (context !== undefined && footer?.when?.(context) === false) return [];
    const place: HintPlace = layer === "global" ? "global" : (footer?.place ?? "action");
    const given = footer?.order ?? 0;
    const order = typeof given === "number" ? given : context === undefined ? 0 : given(context);
    const shown = available(command.id);
    return [{ command, sequence, place, order, index, shown, rank: rankOf(command, place) }];
  });
  commands.sort(
    (a, b) =>
      PLACES.indexOf(a.place) - PLACES.indexOf(b.place) ||
      a.rank - b.rank ||
      b.command.priority - a.command.priority ||
      a.order - b.order ||
      a.index - b.index,
  );
  // A member that is not available keeps its key in its group's hint, as the top row's move up.
  const groupsShown = new Set(
    commands.flatMap(({ command, place, shown }) => {
      const group = command.footer === "hide" ? undefined : command.footer?.group;
      return shown && group !== undefined ? [`${place}:${group}`] : [];
    }),
  );
  const hints: Shown[] = [];
  const groups = new Map<string, Shown>();
  for (const { command, sequence, place, shown } of commands) {
    const footer = command.footer === "hide" ? undefined : command.footer;
    const group = footer?.group;
    const key = group === undefined ? undefined : `${place}:${group}`;
    if (!shown && (key === undefined || !groupsShown.has(key))) continue;
    const keep = footer?.essential === true ? KEEP.move : KEEP[place];
    const joined = key === undefined ? undefined : groups.get(key);
    if (joined !== undefined) {
      // Two members can share a key, one of them passing it to the other.
      const text = (each: Sequence) => each.map((stroke) => formatKey(stroke, platform)).join(" ");
      const same = (each: Sequence) => text(each) === text(sequence);
      if (!joined.sequences.some(same)) joined.sequences.push(sequence);
      joined.keep = Math.max(joined.keep, keep);
      continue;
    }
    const given = footer?.title;
    const title =
      typeof given === "function"
        ? context === undefined
          ? command.title
          : given(context)
        : (given ?? command.title);
    const hint = { place, keep, group, title, sequences: [sequence] };
    if (key !== undefined) groups.set(key, hint);
    hints.push(hint);
  }
  return hints.map(({ keep, title, sequences }) => ({
    key: hintKey(sequences, platform),
    title,
    keep,
  }));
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
  const context = useCommandContext();
  const colours = useColours();
  const version = useKeymapVersion(keymap);
  // What a command's `available` check reads can change with the app state, or in a view.
  const state = useAppState();
  const reported = useSyncExternalStore(subscribeAvailability, availabilityVersion);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version, state and reported stand for what the checks read.
  const parts = useMemo(() => {
    const specs = new Map(context.registry.commands.map((spec) => [spec.id, spec]));
    const available = (id: string) => specs.get(id)?.available?.(context) !== false;
    return footerHints(keymap, available, context).map(({ key, title, keep }) => ({
      text: `${key} ${title}`,
      keep,
      lead: lineWidth(key),
    }));
  }, [keymap, context, version, state, reported]);
  return (
    <box flexShrink={0} height={1}>
      <PartsLine parts={parts} fg={colours.mutedText} leadFg={colours.accent} />
    </box>
  );
}
