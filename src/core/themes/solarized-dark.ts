// From the Solarized palette v1.0.0beta2 by Ethan Schoonover, dark mode: ethanschoonover.com/solarized
import { defineTheme } from "./tokens.ts";

export const SOLARIZED_DARK = defineTheme("solarized-dark", "dark", {
  background: "#002b36", // base03
  surface: "#073642", // base02
  codeLabel: "#00243a", // blue (#268bd2) darkened to a tag background
  border: "#586e75", // base01
  fieldBorder: "#839496", // base0
  text: "#9da9a9", // base1 (#93a1a1) lightened to meet the contrast check
  mutedText: "#839496", // base0
  accent: "#268cd4", // blue (#268bd2) lightened to meet the contrast check
  focus: "#7c81cb", // violet (#6c71c4) lightened to meet the contrast check
  selection: "#19433f", // cyan (#2aa198) darkened to a selection background
  commentHighlight: "#3a3216", // yellow (#b58900) darkened to a highlight background
  commentActive: "#4e2c1d", // orange (#cb4b16) darkened to a highlight background
  searchMatch: "#232a4c", // violet (#6c71c4) darkened to a highlight background
  searchActive: "#b58900", // yellow
  caret: "#93a1a1", // base1
  statusBacklog: "#718c94", // base01 (#586e75) lightened to meet the contrast check
  statusUnstarted: "#268cd4", // blue (#268bd2) lightened to meet the contrast check
  statusStarted: "#b58900", // yellow
  statusComplete: "#859900", // green
  error: "#e35956", // red (#dc322f) lightened to meet the contrast check
  warning: "#e7591e", // orange (#cb4b16) lightened to meet the contrast check
  success: "#859900", // green
  planCardBacklog: "#123843", // base01 (#586e75) darkened to a card background
  planCardUnstarted: "#083e55", // blue (#268bd2) darkened to a card background
  planCardStarted: "#243e2b", // yellow (#b58900) darkened to a card background
  planCardComplete: "#1b412b", // green (#859900) darkened to a card background
  planCardOutside: "#001b22", // base03 (#002b36) darkened to set a card apart from both lanes
  planCardFaded: "#001b22", // base03 (#002b36) darkened to set a card apart from both lanes
  planCardSelected: "#19433f", // cyan (#2aa198) darkened to a selection background
  planFaded: "#657e86", // base01 (#586e75) lightened to meet the contrast check
  planReady: "#268cd4", // blue (#268bd2) lightened to meet the contrast check
  planBlocked: "#e35956", // red (#dc322f) lightened to meet the contrast check
  planNeeds: "#e7591e", // orange (#cb4b16) lightened to meet the contrast check
  planUnblocks: "#7c81cb", // violet (#6c71c4) lightened to meet the contrast check
  diagramFaded: "#657e86", // base01 (#586e75) lightened to meet the contrast check
  syntaxKeyword: "#859900", // green
  syntaxString: "#2aa198", // cyan
  syntaxEscape: "#e04845", // red (#dc322f) lightened to meet the contrast check
  syntaxComment: "#68838b", // base01 (#586e75) lightened to meet the contrast check
  syntaxNumber: "#2aa198", // cyan
  syntaxFunction: "#268bd2", // blue
  syntaxType: "#b58900", // yellow
  syntaxProperty: "#268bd2", // blue
  syntaxParameter: "#d95017", // orange (#cb4b16) lightened to meet the contrast check
  syntaxOperator: "#859900", // green
  syntaxPunctuation: "#839496", // base0
  syntaxHeading: "#d95017", // orange (#cb4b16) lightened to meet the contrast check
  syntaxLink: "#7176c6", // violet (#6c71c4) lightened to meet the contrast check
  syntaxInserted: "#859900", // green
  syntaxDeleted: "#e35956", // red (#dc322f) lightened to meet the contrast check
  iconFolder: "#b58900", // yellow
  iconPage: "#2aa198", // cyan
});
