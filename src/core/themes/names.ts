import { checkName } from "../names.ts";

export const DEFAULT_THEME = "dark";

/** The one check of a theme name, for the user's theme and a project's. */
export function checkThemeName(name: string): void {
  checkName(name, "theme name", "theme-name");
}

/** The project's theme when it has one, else the user's, else the default. */
export function effectiveTheme(
  projectTheme: string | undefined,
  userTheme: string | undefined,
): string {
  return projectTheme ?? userTheme ?? DEFAULT_THEME;
}
