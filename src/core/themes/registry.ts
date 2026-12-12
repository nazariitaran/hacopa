import { CATPPUCCIN_FRAPPE } from "./catppuccin-frappe.ts";
import { CATPPUCCIN_LATTE } from "./catppuccin-latte.ts";
import { CATPPUCCIN_MACCHIATO } from "./catppuccin-macchiato.ts";
import { CATPPUCCIN_MOCHA } from "./catppuccin-mocha.ts";
import { DARK } from "./dark.ts";
import { DRACULA } from "./dracula.ts";
import { GITHUB_DARK } from "./github-dark.ts";
import { GITHUB_LIGHT } from "./github-light.ts";
import { GRUVBOX_DARK } from "./gruvbox-dark.ts";
import { GRUVBOX_LIGHT } from "./gruvbox-light.ts";
import { HACOPA } from "./hacopa.ts";
import { HIGH_CONTRAST_DARK } from "./high-contrast-dark.ts";
import { HIGH_CONTRAST_LIGHT } from "./high-contrast-light.ts";
import { LIGHT } from "./light.ts";
import { MONOKAI } from "./monokai.ts";
import { NORD } from "./nord.ts";
import { ROSE_PINE } from "./rose-pine.ts";
import { ROSE_PINE_DAWN } from "./rose-pine-dawn.ts";
import { SOLARIZED_DARK } from "./solarized-dark.ts";
import { SOLARIZED_LIGHT } from "./solarized-light.ts";
import type { Theme } from "./tokens.ts";
import { TOKYO_NIGHT } from "./tokyo-night.ts";
import { TOKYO_NIGHT_DAY } from "./tokyo-night-day.ts";

/** Every theme hacopa has, by name. */
export const THEMES: readonly Theme[] = [
  CATPPUCCIN_FRAPPE,
  CATPPUCCIN_LATTE,
  CATPPUCCIN_MACCHIATO,
  CATPPUCCIN_MOCHA,
  DARK,
  DRACULA,
  GITHUB_DARK,
  GITHUB_LIGHT,
  GRUVBOX_DARK,
  GRUVBOX_LIGHT,
  HACOPA,
  HIGH_CONTRAST_DARK,
  HIGH_CONTRAST_LIGHT,
  LIGHT,
  MONOKAI,
  NORD,
  ROSE_PINE,
  ROSE_PINE_DAWN,
  SOLARIZED_DARK,
  SOLARIZED_LIGHT,
  TOKYO_NIGHT,
  TOKYO_NIGHT_DAY,
];

export const THEME_NAMES: readonly string[] = THEMES.map((theme) => theme.name);

export function findTheme(name: string): Theme | undefined {
  return THEMES.find((theme) => theme.name === name);
}
