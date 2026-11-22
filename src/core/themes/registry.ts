import { DARK } from "./dark.ts";
import { LIGHT } from "./light.ts";
import type { Theme } from "./tokens.ts";

/** Every theme hacopa has, by name. */
export const THEMES: readonly Theme[] = [DARK, LIGHT];

export const THEME_NAMES: readonly string[] = THEMES.map((theme) => theme.name);

export function findTheme(name: string): Theme | undefined {
  return THEMES.find((theme) => theme.name === name);
}
