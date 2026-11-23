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

/**
 * The Nerd Font icons are mostly codicons. None is in U+F000 to U+F0FF: symbol fonts such as
 * Wingdings map their glyphs there, and a terminal whose font lacks the icon may fall back to one.
 */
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
    statusBacklog: "\uebd9", // nf-cod-issue_draft
    statusUnstarted: "\uebb5", // nf-cod-circle_large
    statusStarted: "\ueac6", // nf-cod-color_mode
    statusComplete: "\uebb3", // nf-cod-pass_filled
    cursor: "\ueab6", // nf-cod-chevron_right
    expanded: "\ueb6e", // nf-cod-triangle_down
    collapsed: "\ueb70", // nf-cod-triangle_right
    sortAscending: "\ueaa1", // nf-cod-arrow_up
    sortDescending: "\uea9a", // nf-cod-arrow_down
    check: "\ueab2", // nf-cod-check
    warning: "\uea6c", // nf-cod-warning
    checkboxOn: "\uf4a7", // nf-oct-checkbox
    checkboxOff: "\uea72", // nf-cod-primitive_square
    moreLeft: "\uf100", // nf-fa-angles_left
    moreRight: "\uf101", // nf-fa-angles_right
  },
};

export const STATUS_ICONS: { readonly [K in StatusCategory]: IconName } = {
  backlog: "statusBacklog",
  unstarted: "statusUnstarted",
  started: "statusStarted",
  complete: "statusComplete",
};
