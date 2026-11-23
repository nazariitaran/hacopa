import type { CliRenderer, KeyEvent, Renderable } from "@opentui/core";
import { type HostCapability, type HostMetadata, type HostPlatform, Keymap } from "@opentui/keymap";
import {
  registerDefaultKeys,
  registerEnabledFields,
  registerMetadataFields,
  registerModBindings,
} from "@opentui/keymap/addons";
import { createOpenTuiKeymapHost } from "@opentui/keymap/opentui";

export type AppKeymap = Keymap<Renderable, KeyEvent>;

/** What a test sets in place of the running process and terminal. */
export interface HostOverrides {
  readonly platform?: HostPlatform;
  /** Whether the terminal reports the command key; OpenTUI knows it once Kitty keys are on. */
  readonly super?: HostCapability;
}

function primaryModifier(platform: HostPlatform): HostMetadata["primaryModifier"] {
  if (platform === "macos") return "super";
  return platform === "unknown" ? "unknown" : "ctrl";
}

function withOverrides(base: HostMetadata, overrides: HostOverrides): HostMetadata {
  const platform = overrides.platform ?? base.platform;
  return {
    platform,
    primaryModifier:
      overrides.platform === undefined ? base.primaryModifier : primaryModifier(platform),
    modifiers:
      overrides.super === undefined
        ? base.modifiers
        : { ...base.modifiers, super: overrides.super },
  };
}

/**
 * The keymap `createDefaultOpenTuiKeymap` builds, with `mod+` bindings and the `layer`, `priority`
 * and `footer` command fields, over a host whose metadata a test can set.
 */
export function createKeymap(renderer: CliRenderer, overrides: HostOverrides = {}): AppKeymap {
  const host = createOpenTuiKeymapHost(renderer);
  const overridden = Object.create(host, {
    metadata: { get: () => withOverrides(host.metadata, overrides) },
  }) as typeof host;
  const keymap = new Keymap(overridden);
  registerDefaultKeys(keymap);
  registerEnabledFields(keymap);
  registerMetadataFields(keymap);
  registerModBindings(keymap);
  keymap.registerCommandFields({
    layer(value, ctx) {
      ctx.attr("layer", value);
    },
    priority(value, ctx) {
      ctx.attr("priority", value);
    },
    footer(value, ctx) {
      ctx.attr("footer", value);
    },
  });
  return keymap;
}

/** The modifier `mod+` stands for, as `registerModBindings` resolves it. */
export function modModifier(keymap: AppKeymap): "super" | "ctrl" {
  const { primaryModifier: primary, modifiers } = keymap.getHostMetadata();
  return primary === "super" && modifiers.super !== "unsupported" ? "super" : "ctrl";
}
