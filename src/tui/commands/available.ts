import { activeCommands } from "./footer.tsx";
import type { AppKeymap } from "./keymap.ts";
import { LAYER_PRIORITY } from "./layers.tsx";
import { type CommandRegistry, type CommandSpec, type LayerId, layerKind } from "./registry.ts";

/** A command that can run now, with the keys that run it, the footer's hint first. */
export interface AvailableCommand {
  readonly spec: CommandSpec;
  readonly keys: readonly string[];
}

/**
 * The commands of the active layers, in the registry's order, leaving out a focused widget's field
 * layers. The palette and help read them as they open, before they cover the screen.
 */
export function availableCommands(
  keymap: AppKeymap,
  registry: CommandRegistry,
): AvailableCommand[] {
  const keysOf = new Map<string, readonly string[]>();
  for (const { id, keys } of activeCommands(keymap)) if (!keysOf.has(id)) keysOf.set(id, keys);
  return registry.commands.flatMap((spec) => {
    const keys = keysOf.get(spec.id);
    return keys === undefined || layerKind(spec.layer) === "field" ? [] : [{ spec, keys }];
  });
}

/** A layer's heading in help: the name after the colon, its hyphens made spaces, capitalised. */
export function layerTitle(layer: LayerId): string {
  if (layer === "global") return "General";
  if (layer === "stack") return "Screens";
  const name = layer.slice(layer.indexOf(":") + 1).replaceAll("-", " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export interface LayerGroup {
  readonly layer: LayerId;
  readonly title: string;
  readonly commands: readonly AvailableCommand[];
}

/** The commands by layer, the top layer first, each group in the registry's order. */
export function byLayer(commands: readonly AvailableCommand[]): LayerGroup[] {
  const groups = new Map<LayerId, AvailableCommand[]>();
  for (const command of commands) {
    const group = groups.get(command.spec.layer);
    if (group === undefined) groups.set(command.spec.layer, [command]);
    else group.push(command);
  }
  const rank = (layer: LayerId) => LAYER_PRIORITY[layerKind(layer)];
  return [...groups]
    .sort(([a], [b]) => rank(b) - rank(a))
    .map(([layer, list]) => ({ layer, title: layerTitle(layer), commands: list }));
}
