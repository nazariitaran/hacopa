// From tokyonight.nvim v4.14.1, the night style: github.com/folke/tokyonight.nvim
import { defineTheme } from "./tokens.ts";

export const TOKYO_NIGHT = defineTheme("tokyo-night", "dark", {
  background: "#1a1b26", // bg
  surface: "#292e42", // bg_highlight
  codeLabel: "#374261", // blue (#7aa2f7) darkened to a tag background
  border: "#3b4261", // fg_gutter
  fieldBorder: "#737aa2", // dark5
  text: "#c0caf5", // fg
  mutedText: "#a9b1d6", // fg_dark
  accent: "#7aa2f7", // blue
  focus: "#bb9af7", // magenta
  selection: "#283457", // bg_visual
  commentHighlight: "#3e2f18", // yellow (#e0af68) darkened to a highlight background
  commentActive: "#613b25", // orange (#ff9e64) darkened to a highlight background
  searchMatch: "#164345", // teal (#1abc9c) darkened to a highlight background
  searchActive: "#ff9e64", // orange
  caret: "#c0caf5", // fg
  statusBacklog: "#888eb0", // dark5 (#737aa2) lightened to meet the contrast check
  statusUnstarted: "#7aa2f7", // blue
  statusStarted: "#e0af68", // yellow
  statusComplete: "#9ece6a", // green
  error: "#f7768e", // red
  warning: "#ff9e64", // orange
  success: "#9ece6a", // green
  planCardBacklog: "#26293a", // comment (#565f89) darkened to a card background
  planCardUnstarted: "#2d3650", // blue (#7aa2f7) darkened to a card background
  planCardStarted: "#423933", // yellow (#e0af68) darkened to a card background
  planCardComplete: "#343f34", // green (#9ece6a) darkened to a card background
  planCardOutside: "#16161e", // bg_dark
  planCardFaded: "#16161e", // bg_dark
  planCardSelected: "#283457", // bg_visual
  planFaded: "#737aa2", // dark5
  planReady: "#7aa2f7", // blue
  planBlocked: "#f7768e", // red
  planNeeds: "#ff9e64", // orange
  planUnblocks: "#9d7cd8", // purple
  diagramFaded: "#737aa2", // dark5
  syntaxKeyword: "#a080d9", // purple (#9d7cd8) lightened to meet the contrast check
  syntaxString: "#9ece6a", // green
  syntaxEscape: "#bb9af7", // magenta
  syntaxComment: "#878fb4", // comment (#565f89) lightened to meet the contrast check
  syntaxNumber: "#ff9e64", // orange
  syntaxFunction: "#7aa2f7", // blue
  syntaxType: "#2ac3de", // blue1
  syntaxProperty: "#73daca", // green1
  syntaxParameter: "#f7768e", // red
  syntaxOperator: "#89ddff", // blue5
  syntaxPunctuation: "#a9b1d6", // fg_dark
  syntaxHeading: "#7aa2f7", // blue
  syntaxLink: "#1abc9c", // teal
  syntaxInserted: "#9ece6a", // green
  syntaxDeleted: "#f7768e", // red
  iconFolder: "#e0af68", // yellow
  iconPage: "#7dcfff", // cyan
});
