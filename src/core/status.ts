export const STATUS_CATEGORIES = ["backlog", "unstarted", "started", "complete"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];

export function isStatusCategory(value: string): value is StatusCategory {
  return (STATUS_CATEGORIES as readonly string[]).includes(value);
}
