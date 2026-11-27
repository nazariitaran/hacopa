import type { CliRenderer, KeyEvent } from "@opentui/core";
import type { KeyBindings } from "../../core/settings.ts";
import { type CommandName, commandName } from "../../log/logger.ts";
import type { AppClipboard } from "../editing/clipboard.ts";
import type { AppStore } from "../state/app-state.ts";
import { type AppKeymap, modModifier } from "./keymap.ts";

export type LayerKind = "global" | "stack" | "page" | "overlay" | "field";
/** One set of commands; keys may clash only across layers, never inside one. */
export type LayerId = "global" | "stack" | `${"page" | "overlay" | "field"}:${string}`;

/** What a command's handler reaches. */
export interface CommandContext {
  readonly renderer: CliRenderer;
  /** The app state, once it has opened after the first frame. */
  app(): AppStore | undefined;
  quit(): void;
  readonly clipboard: AppClipboard;
}

/** What a handler is given: the app's context, with the keymap and the registry it runs in. */
export interface RunContext extends CommandContext {
  readonly keymap: AppKeymap;
  readonly registry: CommandRegistry;
}

/**
 * Where a command's footer hint goes: the cursor moves first, then the actions, then a text field's
 * editing keys, then the keys that switch the view. A global command's hint goes after them all,
 * whatever its place.
 */
export type FooterPlace = "move" | "action" | "edit" | "view";

/** How the footer shows a command: `hide` leaves it out; help and the palette list it still. */
export type FooterSpec =
  | "hide"
  | {
      /** `action` unless given. */
      readonly place?: FooterPlace;
      /**
       * The commands of one group in one place show as one hint, where the first of them would: their
       * keys together, then the first one's title.
       */
      readonly group?: string;
      /**
       * The hint's title, shorter than the command's. A function reads what the title depends on
       * when the footer is drawn, as a button's label; what it reads must notify the footer as an
       * `available` check's does.
       */
      readonly title?: string | ((context: CommandContext) => string);
      /** False while the hint would mislead, though the command still runs from another key. */
      readonly when?: (context: CommandContext) => boolean;
      /**
       * Its order among the hints of its layer, lower first; 0 unless given. A function reads what
       * the order depends on when the footer is drawn, as a layout that gives a key another job.
       */
      readonly order?: number | ((context: CommandContext) => number);
      /**
       * Left out last, with the moves, when the footer is too narrow: help's hint, since help lists
       * every key the footer leaves out.
       */
      readonly essential?: boolean;
    };

/** A key that only moves a cursor: all of them show as one hint, `↑↓←→ Move`. */
export const FOOTER_MOVE: FooterSpec = { place: "move", group: "move", title: "Move" };

export interface CommandSpec {
  readonly id: string;
  readonly title: string;
  readonly layer: LayerId;
  /** The default keys. A `mod+` key on a letter is bound with `ctrl+` too. */
  readonly keys: readonly string[];
  /** How the footer shows it; its first key and its title, among the actions, unless given. */
  readonly footer?: FooterSpec;
  /**
   * False while it could do nothing however it is run, as a page command with no project open: the
   * palette and help leave it out then.
   */
  readonly available?: (context: CommandContext) => boolean;
  /**
   * Returns `false` when it had nothing to do: the key goes on to the next binding. `key` is the key
   * that ran it, when a key did.
   */
  run(context: RunContext, key?: KeyEvent): unknown;
}

export type KeyBindingProblem =
  | { readonly rule: "unknown-command"; readonly command: string }
  | { readonly rule: "not-a-key"; readonly command: CommandName; readonly key: string }
  | {
      readonly rule: "clash";
      readonly command: CommandName;
      readonly other: CommandName;
      readonly key: string;
    };

export interface CommandRegistry {
  readonly commands: readonly CommandSpec[];
  /** The user's keys when they were accepted, else the defaults; what the keymap is given. */
  keysOf(id: string): readonly string[];
  inLayer(layer: LayerId): readonly CommandSpec[];
  /** The user's bindings that were dropped, each leaving its command's defaults in place. */
  readonly problems: readonly KeyBindingProblem[];
}

export function layerKind(layer: LayerId): LayerKind {
  const [kind] = layer.split(":");
  return kind as LayerKind;
}

/** Dotted lower-case words: what `keyBindings` in `settings.json` names. */
const COMMAND_ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

export function isCommandId(id: string): boolean {
  return COMMAND_ID.test(id);
}
const LAYER_ID = /^(global|stack|(page|overlay|field):[a-z][a-z0-9-]*)$/;

function definitionError(message: string): Error {
  return new Error(`command registry: ${message}`);
}

function checkSpec(spec: CommandSpec): void {
  if (!isCommandId(spec.id)) throw definitionError(`"${spec.id}" is not a dotted lower-case id`);
  if (typeof spec.title !== "string" || spec.title.trim() === "") {
    throw definitionError(`${spec.id} has no title`);
  }
  if (!LAYER_ID.test(spec.layer)) throw definitionError(`${spec.id} has no layer`);
}

/** A key with `mod` among its modifiers and a letter, with its `ctrl+` partner after it. */
function withCtrlPartners(keys: readonly string[]): string[] {
  return keys.flatMap((key) => {
    const parts = key.split("+");
    const base = parts.pop();
    const modifiers = parts.map((part) => part.toLowerCase());
    const partnered =
      base !== undefined &&
      /^[a-z]$/i.test(base) &&
      modifiers.includes("mod") &&
      !modifiers.includes("ctrl");
    if (!partnered) return [key];
    const partner = modifiers.map((modifier) => (modifier === "mod" ? "ctrl" : modifier));
    return [key, [...partner, base].join("+")];
  });
}

/**
 * One stroke's match, or undefined when the string is not exactly one key: the parser reads an
 * unknown modifier such as `cmd+q` as five letters typed in turn.
 */
function strokeOf(keymap: AppKeymap, key: string): string | undefined {
  const resolved = key.replace(/(^|\+)mod(?=\+)/gi, `$1${modModifier(keymap)}`);
  try {
    const parts = keymap.parseKeySequence(resolved);
    return parts.length === 1 ? parts[0]?.match : undefined;
  } catch {
    return undefined;
  }
}

interface Bound {
  keys: string[];
  strokes: Map<string, string>;
}

/** Keys and their strokes, with a key whose stroke came earlier in the list dropped. */
function bind(keymap: AppKeymap, keys: readonly string[]): Bound | { bad: string } {
  const strokes = new Map<string, string>();
  for (const key of withCtrlPartners(keys)) {
    const stroke = strokeOf(keymap, key);
    if (stroke === undefined) return { bad: key };
    if (!strokes.has(stroke)) strokes.set(stroke, key);
  }
  return { keys: [...strokes.values()], strokes };
}

function firstClash(a: Bound, b: Bound): string | undefined {
  for (const [stroke, key] of a.strokes) if (b.strokes.has(stroke)) return key;
  return undefined;
}

/**
 * Checks the commands and applies the user's key bindings over their defaults. A binding for an
 * unknown command, with a string that is not one key, or that clashes inside its layer is dropped.
 */
export function createCommandRegistry(options: {
  readonly commands: readonly CommandSpec[];
  readonly keyBindings: KeyBindings;
  readonly keymap: AppKeymap;
}): CommandRegistry {
  const { commands, keyBindings, keymap } = options;
  const byId = new Map<string, CommandSpec>();
  const defaults = new Map<string, Bound>();
  for (const spec of commands) {
    checkSpec(spec);
    if (byId.has(spec.id)) throw definitionError(`${spec.id} is registered twice`);
    byId.set(spec.id, spec);
    const bound = bind(keymap, spec.keys);
    if ("bad" in bound) throw definitionError(`${spec.id} has "${bound.bad}", which is not a key`);
    for (const other of commands) {
      const theirs = defaults.get(other.id);
      if (theirs === undefined || other.layer !== spec.layer) continue;
      const key = firstClash(bound, theirs);
      if (key !== undefined) throw definitionError(`${spec.id} and ${other.id} share ${key}`);
    }
    defaults.set(spec.id, bound);
  }

  const problems: KeyBindingProblem[] = [];
  const overrides = new Map<string, Bound>();
  for (const [id, keys] of Object.entries(keyBindings)) {
    if (!byId.has(id)) {
      problems.push({ rule: "unknown-command", command: id });
      continue;
    }
    const bound = bind(keymap, keys);
    if ("bad" in bound)
      problems.push({ rule: "not-a-key", command: commandName(id), key: bound.bad });
    else overrides.set(id, bound);
  }

  const effective = (id: string): Bound | undefined => overrides.get(id) ?? defaults.get(id);
  // Dropping an override brings its defaults back, which can clash with another override.
  for (let dropped = true; dropped; ) {
    dropped = false;
    for (const id of [...overrides.keys()]) {
      const spec = byId.get(id);
      const mine = overrides.get(id);
      if (spec === undefined || mine === undefined) continue;
      for (const other of commands) {
        const theirs = effective(other.id);
        if (other.id === id || other.layer !== spec.layer || theirs === undefined) continue;
        const key = firstClash(mine, theirs);
        if (key === undefined) continue;
        problems.push({
          rule: "clash",
          command: commandName(id),
          other: commandName(other.id),
          key,
        });
        overrides.delete(id);
        dropped = true;
        break;
      }
    }
  }

  return {
    commands,
    keysOf: (id) => effective(id)?.keys ?? [],
    inLayer: (layer) => commands.filter((spec) => spec.layer === layer),
    problems,
  };
}
