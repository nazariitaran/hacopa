import { CATPPUCCIN_LATTE } from "./catppuccin-latte.ts";
import { CATPPUCCIN_MOCHA } from "./catppuccin-mocha.ts";
import { DARK } from "./dark.ts";
import { GITHUB_DARK } from "./github-dark.ts";
import { GITHUB_LIGHT } from "./github-light.ts";
import { HIGH_CONTRAST_DARK } from "./high-contrast-dark.ts";
import { HIGH_CONTRAST_LIGHT } from "./high-contrast-light.ts";
import { LIGHT } from "./light.ts";
import { MONOKAI } from "./monokai.ts";
import type { Theme } from "./tokens.ts";

/** Every theme hacopa has, by name: dark and light first, then the others by name. */
export const THEMES: readonly Theme[] = [
  DARK,
  LIGHT,
  CATPPUCCIN_LATTE,
  CATPPUCCIN_MOCHA,
  GITHUB_DARK,
  GITHUB_LIGHT,
  HIGH_CONTRAST_DARK,
  HIGH_CONTRAST_LIGHT,
  MONOKAI,
];

export const THEME_NAMES: readonly string[] = THEMES.map((theme) => theme.name);

export function findTheme(name: string): Theme | undefined {
  return THEMES.find((theme) => theme.name === name);
}
