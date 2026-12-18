// From tokyonight.nvim v4.14.1, the day style: github.com/folke/tokyonight.nvim
import { defineTheme } from "./tokens.ts";

export const TOKYO_NIGHT_DAY = defineTheme("tokyo-night-day", "light", {
  background: "#e1e2e7", // bg
  surface: "#c4c8da", // bg_highlight
  codeLabel: "#dfe5f7", // blue (#2e7de9) lightened to a tag background
  border: "#a8aecb", // fg_gutter
  fieldBorder: "#656d98", // dark5 (#68709a) darkened to meet the non-text contrast check
  text: "#2c4c97", // fg (#3760bf) darkened to meet the contrast check
  mutedText: "#5567aa", // fg_dark (#6172b0) darkened to meet the contrast check
  accent: "#1666d3", // blue (#2e7de9) darkened to meet the contrast check
  focus: "#7847bd", // purple
  selection: "#b7c1e3", // bg_visual
  commentHighlight: "#deceb5", // yellow (#8c6c3e) lightened to a highlight background
  commentActive: "#dec4a7", // orange (#b15c00) lightened to a highlight background
  searchMatch: "#bce0d9", // teal (#118c74) lightened to a highlight background
  searchActive: "#874500", // orange (#b15c00) darkened to meet the contrast check
  caret: "#3760bf", // fg
  statusBacklog: "#606890", // dark5 (#68709a) darkened to meet the contrast check
  statusUnstarted: "#1666d3", // blue (#2e7de9) darkened to meet the contrast check
  statusStarted: "#83653a", // yellow (#8c6c3e) darkened to meet the contrast check
  statusComplete: "#577338", // green (#587539) darkened to meet the contrast check
  error: "#d30a44", // red (#f52a65) darkened to meet the contrast check
  warning: "#a45500", // orange (#b15c00) darkened to meet the contrast check
  success: "#577338", // green (#587539) darkened to meet the contrast check
  planCardBacklog: "#d4d6e0", // comment (#848cb5) lightened to a card background
  planCardUnstarted: "#c8d4e7", // blue (#2e7de9) lightened to a card background
  planCardStarted: "#d5d1cf", // yellow (#8c6c3e) lightened to a card background
  planCardComplete: "#ced3cf", // green (#587539) lightened to a card background
  planCardOutside: "#c1c9df", // bg_dark1
  planCardFaded: "#c1c9df", // bg_dark1
  planCardSelected: "#b7c1e3", // bg_visual
  planFaded: "#656d98", // dark5 (#68709a) darkened to meet the contrast check
  planReady: "#1666d3", // blue (#2e7de9) darkened to meet the contrast check
  planBlocked: "#d30a44", // red (#f52a65) darkened to meet the contrast check
  planNeeds: "#a45500", // orange (#b15c00) darkened to meet the contrast check
  planUnblocks: "#7847bd", // purple
  diagramFaded: "#656d98", // dark5 (#68709a) darkened to meet the contrast check
  syntaxKeyword: "#7847bd", // purple
  syntaxString: "#587539", // green
  syntaxEscape: "#8d41ef", // magenta (#9854f1) darkened to meet the contrast check
  syntaxComment: "#616ba0", // comment (#848cb5) darkened to meet the contrast check
  syntaxNumber: "#ac5900", // orange (#b15c00) darkened to meet the contrast check
  syntaxFunction: "#176adc", // blue (#2e7de9) darkened to meet the contrast check
  syntaxType: "#177889", // blue1 (#188092) darkened to meet the contrast check
  syntaxProperty: "#387068", // green1
  syntaxParameter: "#d30a44", // red (#f52a65) darkened to meet the contrast check
  syntaxOperator: "#006a83", // blue5
  syntaxPunctuation: "#5a6cad", // fg_dark (#6172b0) darkened to meet the contrast check
  syntaxHeading: "#176adc", // blue (#2e7de9) darkened to meet the contrast check
  syntaxLink: "#0f7c67", // teal (#118c74) darkened to meet the contrast check
  syntaxInserted: "#577338", // green (#587539) darkened to meet the contrast check
  syntaxDeleted: "#d30a44", // red (#f52a65) darkened to meet the contrast check
  iconFolder: "#83653a", // yellow (#8c6c3e) darkened to meet the non-text contrast check
  iconPage: "#007197", // cyan
});
