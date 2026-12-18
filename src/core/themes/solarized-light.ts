// From the Solarized palette v1.0.0beta2 by Ethan Schoonover, light mode: ethanschoonover.com/solarized
import { defineTheme } from "./tokens.ts";

export const SOLARIZED_LIGHT = defineTheme("solarized-light", "light", {
  background: "#fdf6e3", // base3
  surface: "#eee8d5", // base2
  codeLabel: "#d3e1e8", // blue (#268bd2) lightened to a tag background
  border: "#93a1a1", // base1
  fieldBorder: "#657b83", // base00
  text: "#4f6369", // base01 (#586e75) darkened to meet the contrast check
  mutedText: "#657b83", // base00
  accent: "#2380c1", // blue (#268bd2) darkened to meet the contrast check
  focus: "#6c71c4", // violet
  selection: "#caebe8", // cyan (#2aa198) lightened to a selection background
  commentHighlight: "#eee8d3", // yellow (#b58900) lightened to a highlight background
  commentActive: "#ecd5cc", // orange (#cb4b16) lightened to a highlight background
  searchMatch: "#e1dff2", // violet (#6c71c4) lightened to a highlight background
  searchActive: "#b54212", // orange (#cb4b16) darkened to meet the contrast check
  caret: "#586e75", // base01
  statusBacklog: "#6e7e7e", // base1 (#93a1a1) darkened to meet the contrast check
  statusUnstarted: "#2380c1", // blue (#268bd2) darkened to meet the contrast check
  statusStarted: "#997400", // yellow (#b58900) darkened to meet the contrast check
  statusComplete: "#718200", // green (#859900) darkened to meet the contrast check
  error: "#dc322f", // red
  warning: "#cb4b16", // orange
  success: "#718200", // green (#859900) darkened to meet the contrast check
  planCardBacklog: "#eeeada", // base1 (#93a1a1) lightened to a card background
  planCardUnstarted: "#dfe7e1", // blue (#268bd2) lightened to a card background
  planCardStarted: "#f3e7c3", // yellow (#b58900) lightened to a card background
  planCardComplete: "#ece9c3", // green (#859900) lightened to a card background
  planCardOutside: "#e8e0c6", // base2 (#eee8d5) darkened to set a card apart from both lanes
  planCardFaded: "#e8e0c6", // base2 (#eee8d5) darkened to set a card apart from both lanes
  planCardSelected: "#caebe8", // cyan (#2aa198) lightened to a selection background
  planFaded: "#728383", // base1 (#93a1a1) darkened to meet the contrast check
  planReady: "#2380c1", // blue (#268bd2) darkened to meet the contrast check
  planBlocked: "#dc322f", // red
  planNeeds: "#cb4b16", // orange
  planUnblocks: "#6c71c4", // violet
  diagramFaded: "#728383", // base1 (#93a1a1) darkened to meet the contrast check
  syntaxKeyword: "#718200", // green (#859900) darkened to meet the contrast check
  syntaxString: "#248981", // cyan (#2aa198) darkened to meet the contrast check
  syntaxEscape: "#dc322f", // red
  syntaxComment: "#6e7e7e", // base1 (#93a1a1) darkened to meet the contrast check
  syntaxNumber: "#248981", // cyan (#2aa198) darkened to meet the contrast check
  syntaxFunction: "#2380c1", // blue (#268bd2) darkened to meet the contrast check
  syntaxType: "#997400", // yellow (#b58900) darkened to meet the contrast check
  syntaxProperty: "#2380c1", // blue (#268bd2) darkened to meet the contrast check
  syntaxParameter: "#cb4b16", // orange
  syntaxOperator: "#718200", // green (#859900) darkened to meet the contrast check
  syntaxPunctuation: "#657b83", // base00
  syntaxHeading: "#cb4b16", // orange
  syntaxLink: "#6c71c4", // violet
  syntaxInserted: "#718200", // green (#859900) darkened to meet the contrast check
  syntaxDeleted: "#dc322f", // red
  iconFolder: "#a37b00", // yellow (#b58900) darkened to meet the non-text contrast check
  iconPage: "#269189", // cyan (#2aa198) darkened to meet the non-text contrast check
});
