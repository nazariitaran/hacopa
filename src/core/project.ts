import { HacopaError } from "./errors.ts";

export const STARTUP_PAGES = ["board", "docs"] as const;
export type StartupPage = (typeof STARTUP_PAGES)[number];
export const DEFAULT_STARTUP_PAGE: StartupPage = "board";

export function isStartupPage(value: string): value is StartupPage {
  return (STARTUP_PAGES as readonly string[]).includes(value);
}

export function checkProjectName(name: string): void {
  if (name === "") {
    throw new HacopaError("validation", "a project name cannot be empty", { rule: "project-name" });
  }
}

/** The folder's path, absolute with symlinks resolved, with every other character made a `-`. */
export function defaultProjectName(folder: string): string {
  return folder.replace(/[^A-Za-z0-9-]/gu, "-");
}
