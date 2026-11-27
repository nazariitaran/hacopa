import { HacopaError } from "./errors.ts";
import { checkName } from "./names.ts";

export const STARTUP_PAGES = ["board", "docs"] as const;
export type StartupPage = (typeof STARTUP_PAGES)[number];
export const DEFAULT_STARTUP_PAGE: StartupPage = "board";

export function isStartupPage(value: string): value is StartupPage {
  return (STARTUP_PAGES as readonly string[]).includes(value);
}

export function checkStartupPage(value: string): StartupPage {
  if (isStartupPage(value)) return value;
  throw new HacopaError("validation", `the startup page is one of ${STARTUP_PAGES.join(", ")}`, {
    rule: "startup-page",
    values: [...STARTUP_PAGES],
  });
}

export function checkProjectName(name: string): void {
  checkName(name, "project name", "project-name");
}

/**
 * The folder's own name, the last part of its path, with every character outside `[A-Za-z0-9-]` made
 * a `-`; `project` for the root.
 */
export function defaultProjectName(folder: string): string {
  const name = folder.split("/").findLast((part) => part !== "") ?? "";
  return name === "" ? "project" : name.replace(/[^A-Za-z0-9-]/gu, "-");
}
