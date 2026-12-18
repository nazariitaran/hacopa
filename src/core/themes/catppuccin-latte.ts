// From the Catppuccin palette v1.7.1, the Latte flavour: github.com/catppuccin/palette
import { defineTheme } from "./tokens.ts";

export const CATPPUCCIN_LATTE = defineTheme("catppuccin-latte", "light", {
  background: "#eff1f5", // base
  surface: "#e6e9ef", // mantle
  codeLabel: "#b6caf0", // blue (#1e66f5) lightened to a tag background
  border: "#9ca0b0", // overlay 0
  fieldBorder: "#7c7f93", // overlay 2
  text: "#4c4f69", // text
  mutedText: "#6c6f85", // subtext 0
  accent: "#1e66f5", // blue
  focus: "#8839ef", // mauve
  selection: "#ccd0da", // surface 0
  commentHighlight: "#faf0ce", // yellow (#df8e1d) lightened to meet the contrast check
  commentActive: "#fde7c8", // peach (#fe640b) lightened to meet the contrast check
  searchMatch: "#c8f6f0", // teal (#179299) lightened to a highlight background
  searchActive: "#b34401", // peach (#fe640b) darkened to meet the contrast check
  caret: "#5c5f77", // subtext 1
  statusBacklog: "#6c6f85", // subtext 0
  statusUnstarted: "#1e66f5", // blue
  statusStarted: "#a36715", // yellow (#df8e1d) darkened to meet the contrast check
  statusComplete: "#358524", // green (#40a02b) darkened to meet the contrast check
  error: "#d20f39", // red
  warning: "#ca4b01", // peach (#fe640b) darkened to meet the contrast check
  success: "#358524", // green (#40a02b) darkened to meet the contrast check
  planCardBacklog: "#dfe1e7", // overlay 2 (#7c7f93) lightened to a card background
  planCardUnstarted: "#d2def5", // blue (#1e66f5) lightened to a card background
  planCardStarted: "#ede3d7", // yellow (#df8e1d) lightened to a card background
  planCardComplete: "#d7e6d9", // green (#40a02b) lightened to a card background
  planCardOutside: "#dce0e8", // crust
  planCardFaded: "#dce0e8", // crust
  planCardSelected: "#ccd0da", // surface 0
  planFaded: "#7b7e92", // overlay 1 (#8c8fa1) darkened to meet the contrast check
  planReady: "#1e66f5", // blue
  planBlocked: "#d20f39", // red
  planNeeds: "#ca4b01", // peach (#fe640b) darkened to meet the contrast check
  planUnblocks: "#8839ef", // mauve
  diagramFaded: "#7b7e92", // overlay 1 (#8c8fa1) darkened to meet the contrast check
  syntaxKeyword: "#8839ef", // mauve
  syntaxString: "#358524", // green (#40a02b) darkened to meet the contrast check
  syntaxEscape: "#e243b8", // pink (#ea76cb) darkened to meet the contrast check
  syntaxComment: "#7c7f93", // overlay 2
  syntaxNumber: "#ca4b01", // peach (#fe640b) darkened to meet the contrast check
  syntaxFunction: "#1e66f5", // blue
  syntaxType: "#a36715", // yellow (#df8e1d) darkened to meet the contrast check
  syntaxProperty: "#637afd", // lavender (#7287fd) darkened to meet the contrast check
  syntaxParameter: "#179299", // teal
  syntaxOperator: "#038ec4", // sky (#04a5e5) darkened to meet the contrast check
  syntaxPunctuation: "#7c7f93", // overlay 2
  syntaxHeading: "#d20f39", // red
  syntaxLink: "#d1654d", // rosewater (#dc8a78) darkened to meet the contrast check
  syntaxInserted: "#358524", // green (#40a02b) darkened to meet the contrast check
  syntaxDeleted: "#d20f39", // red
  iconFolder: "#a36715", // yellow (#df8e1d) darkened to meet the contrast check
  iconPage: "#1a7a8a", // teal (#179299) darkened to meet the contrast check
});
