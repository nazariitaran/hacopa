// From the Dracula specification v2.0, Dracula Classic: draculatheme.com/spec
import { defineTheme } from "./tokens.ts";

export const DRACULA = defineTheme("dracula", "dark", {
  background: "#282a36", // background
  surface: "#343746", // background light
  codeLabel: "#3f4e5e", // cyan (#8be9fd) darkened to a tag background
  border: "#6272a4", // comment
  fieldBorder: "#7280ad", // comment (#6272a4) lightened to meet the non-text contrast check
  text: "#f8f8f2", // foreground
  mutedText: "#99a3c4", // comment (#6272a4) lightened to meet the contrast check
  accent: "#8be9fd", // cyan
  focus: "#bd93f9", // purple
  selection: "#44475a", // selection
  commentHighlight: "#46491c", // yellow (#f1fa8c) darkened to a highlight background
  commentActive: "#6e4d2a", // orange (#ffb86c) darkened to a highlight background
  searchMatch: "#214b55", // cyan (#8be9fd) darkened to a highlight background
  searchActive: "#ffb86c", // orange
  caret: "#f8f8f2", // foreground
  statusBacklog: "#99a3c4", // comment (#6272a4) lightened to meet the contrast check
  statusUnstarted: "#8be9fd", // cyan
  statusStarted: "#f1fa8c", // yellow
  statusComplete: "#50fa7b", // green
  error: "#ff7b7b", // red (#ff5555) lightened to meet the contrast check
  warning: "#ffb86c", // orange
  success: "#50fa7b", // green
  planCardBacklog: "#34384c", // comment (#6272a4) darkened to a card background
  planCardUnstarted: "#3c505e", // cyan (#8be9fd) darkened to a card background
  planCardStarted: "#505447", // yellow (#f1fa8c) darkened to a card background
  planCardComplete: "#305444", // green (#50fa7b) darkened to a card background
  planCardOutside: "#21222c", // background dark
  planCardFaded: "#21222c", // background dark
  planCardSelected: "#44475a", // selection
  planFaded: "#7280ad", // comment (#6272a4) lightened to meet the contrast check
  planReady: "#8be9fd", // cyan
  planBlocked: "#ff7b7b", // red (#ff5555) lightened to meet the contrast check
  planNeeds: "#ffb86c", // orange
  planUnblocks: "#bd93f9", // purple
  diagramFaded: "#7280ad", // comment (#6272a4) lightened to meet the contrast check
  syntaxKeyword: "#ff79c6", // pink
  syntaxString: "#f1fa8c", // yellow
  syntaxEscape: "#f1fa8c", // yellow
  syntaxComment: "#99a3c4", // comment (#6272a4) lightened to meet the contrast check
  syntaxNumber: "#ffb86c", // orange
  syntaxFunction: "#50fa7b", // green
  syntaxType: "#8be9fd", // cyan
  syntaxProperty: "#f8f8f2", // foreground
  syntaxParameter: "#ff7b7b", // red (#ff5555) lightened to meet the contrast check
  syntaxOperator: "#ff79c6", // pink
  syntaxPunctuation: "#f8f8f2", // foreground
  syntaxHeading: "#bd93f9", // purple
  syntaxLink: "#8be9fd", // cyan
  syntaxInserted: "#50fa7b", // green
  syntaxDeleted: "#ff7b7b", // red (#ff5555) lightened to meet the contrast check
  iconFolder: "#f1fa8c", // yellow
  iconPage: "#8be9fd", // cyan
});
