import { HacopaError } from "../errors.ts";
import { checkName } from "../names.ts";
import { HACOPA } from "./hacopa.ts";
import { findTheme, THEME_NAMES } from "./registry.ts";
import type { Theme } from "./tokens.ts";

export const DEFAULT_THEME = HACOPA.name;

/** The one check of a theme name being set, for the user's theme and a project's. */
export function checkThemeName(name: string): void {
  if (findTheme(name) !== undefined) return;
  throw new HacopaError("validation", `theme is one of ${THEME_NAMES.join(", ")}`, {
    rule: "theme-name",
    values: [...THEME_NAMES],
  });
}

/**
 * The check of a theme name that is already stored. It accepts a name that is not in the registry,
 * so a hand edit or another hacopa's theme does not stop every command; the TUI draws the default.
 */
export function checkStoredThemeName(name: string): void {
  checkName(name, "theme name", "theme-name");
}

/** The project's theme when it has one, else the user's, else the default. */
export function effectiveTheme(
  projectTheme: string | undefined,
  userTheme: string | undefined,
): string {
  return projectTheme ?? userTheme ?? DEFAULT_THEME;
}

export interface AppliedTheme {
  readonly theme: Theme;
  /** The effective name when no theme has it, so the default is drawn instead. */
  readonly unknownName?: string;
}

/** The theme the effective name gives, or the default theme when there is no such theme. */
export function appliedTheme(
  projectTheme: string | undefined,
  userTheme: string | undefined,
): AppliedTheme {
  const name = effectiveTheme(projectTheme, userTheme);
  const theme = findTheme(name);
  return theme === undefined ? { theme: HACOPA, unknownName: name } : { theme };
}

/** The notice for a theme name that no theme has. */
export function unknownThemeNotice(name: string): string {
  return `there is no theme "${name}"; showing ${DEFAULT_THEME}; the themes: ${THEME_NAMES.join(", ")}`;
}
