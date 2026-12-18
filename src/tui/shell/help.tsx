import { useMemo } from "react";
import { type AvailableCommand, byLayer, layerTitle } from "../commands/available.ts";
import type { LayerId } from "../commands/registry.ts";
import { type GridSection, SectionGrid } from "../widgets/section-grid.tsx";
import { useAppStore } from "./app-slot.tsx";
import { commandListOf } from "./command-lists.ts";
import { useScreen } from "./screen-place.tsx";

/**
 * Layers shown under another's heading: a page's filter and table keys are the page's to its user,
 * and Back is as general as Quit.
 */
const SHOWN_UNDER: Partial<Record<LayerId, LayerId>> = {
  stack: "global",
  "field:ticket-view": "page:tickets",
  "field:ticket-table": "page:tickets",
  "field:docs-tree": "page:docs",
  "field:inbox-table": "page:inbox",
  "field:milestones-table": "page:milestones",
  "field:plans-table": "page:plans",
  "field:settings-keys": "page:settings",
  "field:reader-find-close": "field:reader-find",
};

/**
 * A section per heading, the top layer first, then its commands with every key that runs each, and
 * the general ones apart. A command with no key is left out, as is one whose every key a higher
 * layer took; the palette still lists both.
 */
export function helpSections(commands: readonly AvailableCommand[]) {
  const keyed = commands.filter((command) => !command.keysTaken && command.keys.length > 0);
  const merged = new Map<LayerId, AvailableCommand[]>();
  for (const group of byLayer(keyed)) {
    const under = SHOWN_UNDER[group.layer] ?? group.layer;
    const held = merged.get(under) ?? [];
    // Deleted first, so a heading takes the place of the lowest layer under it.
    merged.delete(under);
    merged.set(under, [...held, ...group.commands]);
  }
  const sections = [...merged].map(
    ([layer, list]): GridSection => ({
      key: layer,
      title: layerTitle(layer),
      rows: list.map(({ spec, keys }) => ({
        key: spec.id,
        label: keys.join(", "),
        text: spec.title,
      })),
    }),
  );
  return {
    sections: sections.filter((section) => section.key !== "global"),
    general: sections.find((section) => section.key === "global"),
  };
}

/** The `help` screen: the keys that worked when it opened, under headings. */
export function HelpScreen() {
  const app = useAppStore();
  const { screen, isTop, active } = useScreen();
  const commands = app === undefined ? undefined : commandListOf(app, screen.id);
  const { sections, general } = useMemo(() => helpSections(commands ?? []), [commands]);
  if (commands === undefined) return null;
  return (
    <box width="100%" height="100%" alignItems="center" justifyContent="center">
      <SectionGrid
        title="Help"
        empty="No keys"
        sections={sections}
        wide={general}
        focused={isTop}
        active={active}
      />
    </box>
  );
}
