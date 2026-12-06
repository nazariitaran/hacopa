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

export const MAX_HIDE_DONE_DAYS = 9999;
const DAY_MS = 86_400_000;

/** The project setting `hideDoneAfterDays`: a whole number of days, 1 to `MAX_HIDE_DONE_DAYS`. */
export function checkHideDoneAfterDays(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1) {
    if (value <= MAX_HIDE_DONE_DAYS) return value;
  }
  throw new HacopaError(
    "validation",
    `Done tickets hide after a whole number of days from 1 to ${MAX_HIDE_DONE_DAYS}`,
    { rule: "hide-done-days", max: MAX_HIDE_DONE_DAYS },
  );
}

/** Days as text, as the command line and the database give them: digits only. */
export function hideDoneAfterDaysFromText(text: string): number {
  return checkHideDoneAfterDays(/^\d{1,9}$/.test(text) ? Number(text) : text);
}

/**
 * The time before which a Done ticket's last change hides it, `days` before `now`; null when the
 * setting is unset, so nothing is hidden.
 */
export function hideDoneBefore(days: number | undefined, now: number): number | null {
  return days === undefined ? null : now - days * DAY_MS;
}
