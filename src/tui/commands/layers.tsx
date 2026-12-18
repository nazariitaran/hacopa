import { CliRenderEvents, type CliRenderer, type KeyEvent, type Renderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useBindings, useKeymap } from "@opentui/keymap/react";
import { useRenderer } from "@opentui/react";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import {
  type CommandContext,
  type CommandRegistry,
  type LayerId,
  type LayerKind,
  layerKind,
  type RunContext,
} from "./registry.ts";

/** A higher layer takes a key first. */
export const LAYER_PRIORITY: Record<LayerKind, number> = {
  global: 0,
  stack: 5,
  page: 10,
  overlay: 20,
  field: 30,
};

/**
 * A field layer active while focus is anywhere inside its target, such as a form's: it ranks below
 * the focused widget's own layer, so that widget takes a key first and can pass it on.
 */
export const WITHIN_PRIORITY = 25;

interface Commands {
  readonly registry: CommandRegistry;
  readonly context: RunContext;
}

const CommandsContext = createContext<Commands | null>(null);

function useCommands(): Commands {
  const commands = useContext(CommandsContext);
  if (commands === null)
    throw new Error("no command registry: wrap the tree in <CommandsProvider>");
  return commands;
}

/** Every command with the keys it has, the user's bindings applied. */
export function useCommandRegistry(): CommandRegistry {
  return useCommands().registry;
}

/** What the commands' handlers reach, for a component that acts as one. */
export function useCommandContext(): RunContext {
  return useCommands().context;
}

const focusedEditorMatchers = new WeakMap<CliRenderer, ReactiveMatcher>();

/** False while a field has focus, so typed letters reach the field; it tells the footer when it flips. */
export function noFieldFocused(renderer: CliRenderer): ReactiveMatcher {
  let matcher = focusedEditorMatchers.get(renderer);
  if (matcher !== undefined) return matcher;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  matcher = {
    get: () => renderer.currentFocusedEditor === null,
    subscribe(onChange) {
      if (listeners.size === 0) renderer.on(CliRenderEvents.FOCUSED_EDITOR, notify);
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0) renderer.off(CliRenderEvents.FOCUSED_EDITOR, notify);
      };
    },
  };
  focusedEditorMatchers.set(renderer, matcher);
  return matcher;
}

export interface LayerOptions {
  /** False while the layer is not on top: a page under an overlay, a covered screen. */
  readonly active?: ReactiveMatcher;
}

export interface FieldLayerOptions extends LayerOptions {
  /** The field; the layer's keys run only while it has focus. */
  readonly target: { current: Renderable | null };
  /** The keys run while focus is on the target or anything inside it. */
  readonly within?: boolean;
}

function both(a: ReactiveMatcher, b: ReactiveMatcher | undefined): ReactiveMatcher {
  if (b === undefined) return a;
  return {
    get: () => a.get() && b.get(),
    subscribe(onChange) {
      const offA = a.subscribe(onChange);
      const offB = b.subscribe(onChange);
      return () => {
        offA();
        offB();
      };
    },
  };
}

/** Registers the layer's commands from the registry, with the keys the registry gives them. */
export function useCommandLayer(layer: `field:${string}`, options: FieldLayerOptions): void;
export function useCommandLayer(
  layer: Exclude<LayerId, `field:${string}`>,
  options?: LayerOptions,
): void;
export function useCommandLayer(
  layer: LayerId,
  options: LayerOptions & Partial<Pick<FieldLayerOptions, "target" | "within">> = {},
): void {
  const { registry, context } = useCommands();
  const renderer = useRenderer();
  const { active, target, within = false } = options;
  if (layerKind(layer) === "field" && target === undefined) {
    throw new Error(`the command layer ${layer} has no target field`);
  }
  useBindings(() => {
    const kind = layerKind(layer);
    const specs = registry.inLayer(layer);
    // A field's own keys live in its field layer; every other layer leaves typed keys to the field.
    const enabled = kind === "field" ? active : both(noFieldFocused(renderer), active);
    const field = kind === "field";
    const priority = field && within ? WITHIN_PRIORITY : LAYER_PRIORITY[kind];
    return {
      priority,
      ...(enabled === undefined ? {} : { enabled }),
      ...(field
        ? { targetRef: target, targetMode: within ? ("focus-within" as const) : ("focus" as const) }
        : {}),
      commands: specs.map((spec) => ({
        name: spec.id,
        title: spec.title,
        layer,
        priority,
        ...(spec.footer === undefined ? {} : { footer: spec.footer }),
        run: ({ event }: { readonly event?: KeyEvent }) =>
          spec.run(context, event) === false ? false : undefined,
      })),
      bindings: specs.flatMap((spec) =>
        registry.keysOf(spec.id).map((key) => ({ key, cmd: spec.id })),
      ),
    };
  }, [registry, context, renderer, layer, active, target, within]);
}

function GlobalLayer() {
  useCommandLayer("global");
  return null;
}

/** Gives the tree the registry and registers the global layer. */
export function CommandsProvider(props: {
  registry: CommandRegistry;
  context: CommandContext;
  children?: ReactNode;
}) {
  const { registry, context, children } = props;
  const keymap = useKeymap();
  const value = useMemo(
    () => ({ registry, context: { ...context, keymap, registry } }),
    [registry, context, keymap],
  );
  return (
    <CommandsContext.Provider value={value}>
      <GlobalLayer />
      {children}
    </CommandsContext.Provider>
  );
}
