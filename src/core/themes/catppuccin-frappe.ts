// From the Catppuccin palette v1.7.1, the Frappé flavour: github.com/catppuccin/palette
import { defineTheme } from "./tokens.ts";

export const CATPPUCCIN_FRAPPE = defineTheme("catppuccin-frappe", "dark", {
  background: "#303446", // base
  surface: "#414559", // surface 0
  codeLabel: "#4f5875", // blue (#8caaee) darkened to a tag background
  border: "#737994", // overlay 0
  fieldBorder: "#949cbb", // overlay 2
  text: "#c6d0f5", // text
  mutedText: "#a5adce", // subtext 0
  accent: "#8caaee", // blue
  focus: "#ca9ee6", // mauve
  selection: "#51576d", // surface 1
  commentHighlight: "#5a4722", // yellow (#e5c890) darkened to a highlight background
  commentActive: "#7c492f", // peach (#ef9f76) darkened to a highlight background
  searchMatch: "#2b5659", // teal (#81c8be) darkened to a highlight background
  searchActive: "#ef9f76", // peach
  caret: "#eebebe", // flamingo
  statusBacklog: "#a5adce", // subtext 0
  statusUnstarted: "#8caaee", // blue
  statusStarted: "#e5c890", // yellow
  statusComplete: "#a6d189", // green
  error: "#ea999c", // maroon
  warning: "#ef9f76", // peach
  success: "#a6d189", // green
  planCardBacklog: "#44495d", // overlay 2 (#949cbb) darkened to a card background
  planCardUnstarted: "#424c68", // blue (#8caaee) darkened to a card background
  planCardStarted: "#545255", // yellow (#e5c890) darkened to a card background
  planCardComplete: "#485353", // green (#a6d189) darkened to a card background
  planCardOutside: "#232634", // crust
  planCardFaded: "#232634", // crust
  planCardSelected: "#51576d", // surface 1
  planFaded: "#949cbb", // overlay 2
  planReady: "#8caaee", // blue
  planBlocked: "#ea999c", // maroon
  planNeeds: "#ef9f76", // peach
  planUnblocks: "#ca9ee6", // mauve
  diagramFaded: "#949cbb", // overlay 2
  syntaxKeyword: "#ca9ee6", // mauve
  syntaxString: "#a6d189", // green
  syntaxEscape: "#f4b8e4", // pink
  syntaxComment: "#a5adce", // subtext 0
  syntaxNumber: "#ef9f76", // peach
  syntaxFunction: "#8caaee", // blue
  syntaxType: "#e5c890", // yellow
  syntaxProperty: "#babbf1", // lavender
  syntaxParameter: "#81c8be", // teal
  syntaxOperator: "#99d1db", // sky
  syntaxPunctuation: "#a5adce", // subtext 0
  syntaxHeading: "#ea999c", // maroon
  syntaxLink: "#f2d5cf", // rosewater
  syntaxInserted: "#a6d189", // green
  syntaxDeleted: "#ea999c", // maroon
  iconFolder: "#e5c890", // yellow
  iconPage: "#85c1dc", // sapphire
});
