import { PALETTE_LAYER, PALETTE_TOGGLE_LAYER } from "../widgets/commands.ts";
import { activeCommands } from "./footer.tsx";
import type { CommandSpec, LayerId, RunContext } from "./registry.ts";

/** A command that can run now, with the keys that run it, the footer's hint first. */
export interface AvailableCommand {
  readonly spec: CommandSpec;
  readonly keys: readonly string[];
  /** It has keys, and a higher layer took every one, so no key runs it now. */
  readonly keysTaken: boolean;
  /** The priority its layer was registered with: help puts a higher one first. */
  readonly priority: number;
}

/**
 * Never listed: the palette's and help's own layers, and a text field's copy, cut and paste, which
 * are the platform's keys and act only on the field that has focus.
 */
const UNLISTED: ReadonlySet<LayerId> = new Set<LayerId>([
  "overlay:palette",
  PALETTE_LAYER,
  PALETTE_TOGGLE_LAYER,
  "overlay:help",
  "field:text",
]);

/**
 * The commands of the active layers, the focused widget's field layer and those around it
 * included, in the registry's order, leaving out the `UNLISTED` layers and a command that is not
 * `available`. The palette and help read them as they open, before they cover the screen.
 */
export function availableCommands(context: RunContext): AvailableCommand[] {
  const specs = new Map(context.registry.commands.map((spec) => [spec.id, spec]));
  const available = (id: string) => specs.get(id)?.available?.(context) !== false;
  const active = new Map<
    string,
    { keys: readonly string[]; keysTaken: boolean; priority: number }
  >();
  for (const { id, keys, keysTaken, priority } of activeCommands(context.keymap, available)) {
    if (!active.has(id)) active.set(id, { keys, keysTaken, priority });
  }
  return context.registry.commands.flatMap((spec) => {
    const found = active.get(spec.id);
    if (found === undefined || UNLISTED.has(spec.layer)) return [];
    return available(spec.id) ? [{ spec, ...found }] : [];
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

/**
 * The commands by layer, the top layer first, so the focused widget's own layer comes before one
 * active while focus is within it, as a form's; each group in the registry's order.
 */
export function byLayer(commands: readonly AvailableCommand[]): LayerGroup[] {
  const groups = new Map<LayerId, AvailableCommand[]>();
  for (const command of commands) {
    const group = groups.get(command.spec.layer);
    if (group === undefined) groups.set(command.spec.layer, [command]);
    else group.push(command);
  }
  const rank = (list: readonly AvailableCommand[]) => list[0]?.priority ?? 0;
  return [...groups]
    .sort(([, a], [, b]) => rank(b) - rank(a))
    .map(([layer, list]) => ({ layer, title: layerTitle(layer), commands: list }));
}
