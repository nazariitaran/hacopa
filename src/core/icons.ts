import type { Readiness } from "./plan/readiness.ts";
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
  "moreUp",
  "moreDown",
  "expand",
  "folder",
  "folderOpen",
  "page",
  "note",
  "tip",
  "danger",
  "openTab",
  "milestone",
  "blocked",
  "ready",
  "changed",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

/** Each icon is one UTF-16 unit and one cell wide. */
export type Icons = { readonly [K in IconName]: string };

/**
 * Each Nerd Font icon with its glyph's Nerd Fonts name. They are mostly codicons. None is in
 * U+F000 to U+F0FF: symbol fonts such as Wingdings map their glyphs there, and a terminal whose
 * font lacks the icon may fall back to one.
 */
const NERD_FONT: { readonly [K in IconName]: readonly [glyph: string, char: string] } = {
  statusBacklog: ["nf-cod-issue_draft", ""],
  statusUnstarted: ["nf-cod-circle_large", ""],
  statusStarted: ["nf-cod-color_mode", ""],
  statusComplete: ["nf-cod-pass_filled", ""],
  cursor: ["nf-cod-chevron_right", ""],
  expanded: ["nf-cod-triangle_down", ""],
  collapsed: ["nf-cod-triangle_right", ""],
  sortAscending: ["nf-cod-arrow_up", ""],
  sortDescending: ["nf-cod-arrow_down", ""],
  check: ["nf-cod-check", ""],
  warning: ["nf-cod-warning", ""],
  checkboxOn: ["nf-oct-checkbox", ""],
  checkboxOff: ["nf-cod-primitive_square", ""],
  moreLeft: ["nf-fa-angles_left", ""],
  moreRight: ["nf-fa-angles_right", ""],
  moreUp: ["nf-fa-angles_up", ""],
  moreDown: ["nf-fa-angles_down", ""],
  expand: ["nf-cod-screen_full", ""],
  folder: ["nf-cod-folder", ""],
  folderOpen: ["nf-cod-folder_opened", ""],
  page: ["nf-cod-file", ""],
  note: ["nf-cod-info", ""],
  tip: ["nf-cod-lightbulb", ""],
  danger: ["nf-cod-error", ""],
  openTab: ["nf-cod-circle_filled", ""],
  milestone: ["nf-cod-milestone", ""],
  blocked: ["nf-cod-circle_slash", ""],
  ready: ["nf-cod-play", ""],
  changed: ["nf-cod-circle_small_filled", ""],
};

function nerdFont(part: 0 | 1): Icons {
  const out = {} as { [K in IconName]: string };
  for (const name of ICON_NAMES) out[name] = NERD_FONT[name][part];
  return out;
}

/** The Nerd Fonts name of each Nerd Font icon's glyph, such as `nf-cod-check`. */
export const NERD_FONT_GLYPHS: { readonly [K in IconName]: string } = nerdFont(0);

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
    moreUp: "⇑",
    moreDown: "⇓",
    expand: "↗",
    folder: "■",
    folderOpen: "▢",
    page: "≡",
    note: "ℹ",
    tip: "★",
    danger: "✖",
    openTab: "◆",
    milestone: "⚑",
    blocked: "⊘",
    ready: "▷",
    changed: "•",
  },
  "nerd-font": nerdFont(1),
};

export const STATUS_ICONS: { readonly [K in StatusCategory]: IconName } = {
  backlog: "statusBacklog",
  unstarted: "statusUnstarted",
  started: "statusStarted",
  complete: "statusComplete",
};

/** Done and in progress share the status icons; `check` and the unstarted circle mean one thing. */
export const READINESS_ICONS: { readonly [K in Readiness]: IconName } = {
  done: "statusComplete",
  "in-progress": "statusStarted",
  ready: "ready",
  blocked: "blocked",
};
