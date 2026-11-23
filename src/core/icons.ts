import type { StatusCategory } from "./status.ts";

export const ICON_SETS = ["unicode", "nerd-font"] as const;
export type IconSet = (typeof ICON_SETS)[number];

export const ICON_NAMES = [
  "statusBacklog",
  "statusUnstarted",
  "statusStarted",
  "statusComplete",
  "cursor",
  "expanded",
  "collapsed",
  "sortAscending",
  "sortDescending",
  "check",
  "warning",
  "checkboxOn",
  "checkboxOff",
  "moreLeft",
  "moreRight",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

/** Each icon is one UTF-16 unit and one cell wide. */
export type Icons = { readonly [K in IconName]: string };

/** The Nerd Font icons are Font Awesome glyphs in the private use area, below U+FFFF. */
export const ICONS: { readonly [K in IconSet]: Icons } = {
  unicode: {
    statusBacklog: "◌",
    statusUnstarted: "○",
    statusStarted: "◐",
    statusComplete: "●",
    cursor: "›",
    expanded: "▾",
    collapsed: "▸",
    sortAscending: "↑",
    sortDescending: "↓",
    check: "✓",
    warning: "▲",
    checkboxOn: "▣",
    checkboxOff: "□",
    moreLeft: "«",
    moreRight: "»",
  },
  "nerd-font": {
    statusBacklog: "",
    statusUnstarted: "",
    statusStarted: "",
    statusComplete: "",
    cursor: "",
    expanded: "",
    collapsed: "",
    sortAscending: "",
    sortDescending: "",
    check: "",
    warning: "",
    checkboxOn: "",
    checkboxOff: "",
    moreLeft: "",
    moreRight: "",
  },
};

export const STATUS_ICONS: { readonly [K in StatusCategory]: IconName } = {
  backlog: "statusBacklog",
  unstarted: "statusUnstarted",
  started: "statusStarted",
  complete: "statusComplete",
};
