// From the gruvbox palette v3.0.1-rc.0, dark mode, medium contrast: github.com/morhetz/gruvbox
import { defineTheme } from "./tokens.ts";

export const GRUVBOX_DARK = defineTheme("gruvbox-dark", "dark", {
  background: "#282828", // bg0
  surface: "#3c3836", // bg1
  codeLabel: "#4a4e4a", // bright blue (#83a598) darkened to a tag background
  border: "#665c54", // bg3
  fieldBorder: "#928374", // gray
  text: "#ebdbb2", // fg1
  mutedText: "#a89984", // fg4
  accent: "#83a598", // bright blue
  focus: "#d3869b", // bright purple
  selection: "#504945", // bg2
  commentHighlight: "#4a3c1c", // bright yellow (#fabd2f) darkened to a highlight background
  commentActive: "#624025", // bright orange (#fe8019) darkened to a highlight background
  searchMatch: "#25493b", // bright aqua (#8ec07c) darkened to a highlight background
  searchActive: "#fabd2f", // bright yellow
  caret: "#fbf1c7", // fg0
  statusBacklog: "#a89984", // fg4
  statusUnstarted: "#83a598", // bright blue
  statusStarted: "#fabd2f", // bright yellow
  statusComplete: "#b8bb26", // bright green
  error: "#fc6655", // bright red (#fb4934) lightened to meet the contrast check
  warning: "#fe8019", // bright orange
  success: "#b8bb26", // bright green
  planCardBacklog: "#3d3a37", // gray (#928374) darkened to a card background
  planCardUnstarted: "#3a413e", // bright blue (#83a598) darkened to a card background
  planCardStarted: "#524629", // bright yellow (#fabd2f) darkened to a card background
  planCardComplete: "#454528", // bright green (#b8bb26) darkened to a card background
  planCardOutside: "#1d2021", // bg0_h
  planCardFaded: "#1d2021", // bg0_h
  planCardSelected: "#504945", // bg2
  planFaded: "#928374", // gray
  planReady: "#83a598", // bright blue
  planBlocked: "#fc6655", // bright red (#fb4934) lightened to meet the contrast check
  planNeeds: "#fe8019", // bright orange
  planUnblocks: "#d3869b", // bright purple
  diagramFaded: "#928374", // gray
  syntaxKeyword: "#fb5f4d", // bright red (#fb4934) lightened to meet the contrast check
  syntaxString: "#b8bb26", // bright green
  syntaxEscape: "#fe8019", // bright orange
  syntaxComment: "#a89984", // fg4
  syntaxNumber: "#d3869b", // bright purple
  syntaxFunction: "#b8bb26", // bright green
  syntaxType: "#fabd2f", // bright yellow
  syntaxProperty: "#83a598", // bright blue
  syntaxParameter: "#fe8019", // bright orange
  syntaxOperator: "#ebdbb2", // fg1
  syntaxPunctuation: "#a89984", // fg4
  syntaxHeading: "#b8bb26", // bright green
  syntaxLink: "#d3869b", // bright purple
  syntaxInserted: "#b8bb26", // bright green
  syntaxDeleted: "#fc6655", // bright red (#fb4934) lightened to meet the contrast check
  iconFolder: "#fabd2f", // bright yellow
  iconPage: "#83a598", // bright blue
});
