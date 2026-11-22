import { checkName } from "./names.ts";

export const STARTUP_PAGES = ["board", "docs"] as const;
export type StartupPage = (typeof STARTUP_PAGES)[number];
export const DEFAULT_STARTUP_PAGE: StartupPage = "board";

export function isStartupPage(value: string): value is StartupPage {
  return (STARTUP_PAGES as readonly string[]).includes(value);
}

export function checkProjectName(name: string): void {
  checkName(name, "project name", "project-name");
}
