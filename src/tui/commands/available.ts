import { activeCommands } from "./footer.tsx";
import { LAYER_PRIORITY } from "./layers.tsx";
import { type CommandSpec, type LayerId, layerKind, type RunContext } from "./registry.ts";

/** A command that can run now, with the keys that run it, the footer's hint first. */
export interface AvailableCommand {
  readonly spec: CommandSpec;
  readonly keys: readonly string[];
}

/**
 * The commands of the active layers, in the registry's order, leaving out a focused widget's field
 * layers and a command that is not `available`. The palette and help read them as they open,
 * before they cover the screen.
 */
export function availableCommands(context: RunContext): AvailableCommand[] {
  const keysOf = new Map<string, readonly string[]>();
  for (const { id, keys } of activeCommands(context.keymap)) {
    if (!keysOf.has(id)) keysOf.set(id, keys);
  }
  return context.registry.commands.flatMap((spec) => {
    const keys = keysOf.get(spec.id);
    if (keys === undefined || layerKind(spec.layer) === "field") return [];
    return spec.available?.(context) === false ? [] : [{ spec, keys }];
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
