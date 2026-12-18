// From the Rosé Pine palette v4.0.1, the dawn variant: github.com/rose-pine/palette
import { defineTheme } from "./tokens.ts";

export const ROSE_PINE_DAWN = defineTheme("rose-pine-dawn", "light", {
  background: "#faf4ed", // base
  surface: "#fffaf3", // surface
  codeLabel: "#d0dada", // pine (#286983) lightened to a tag background
  border: "#9893a5", // muted
  fieldBorder: "#797593", // subtle
  text: "#464261", // text
  mutedText: "#797593", // subtle
  accent: "#286983", // pine
  focus: "#c95751", // rose (#d7827e) darkened to meet the contrast check
  selection: "#dfdad9", // highlight med
  commentHighlight: "#f2e9dd", // gold (#ea9d34) lightened to a highlight background
  commentActive: "#efd6d4", // rose (#d7827e) lightened to a highlight background
  searchMatch: "#d4ebe9", // foam (#56949f) lightened to a highlight background
  searchActive: "#9e5c0a", // gold (#ea9d34) darkened to meet the contrast check
  caret: "#464261", // text
  statusBacklog: "#797593", // subtle
  statusUnstarted: "#286983", // pine
  statusStarted: "#b06d12", // gold (#ea9d34) darkened to meet the contrast check
  statusComplete: "#4c838d", // foam (#56949f) darkened to meet the contrast check
  error: "#b4637a", // love
  warning: "#b06d12", // gold (#ea9d34) darkened to meet the contrast check
  success: "#4c838d", // foam (#56949f) darkened to meet the contrast check
  planCardBacklog: "#e8e2e0", // subtle (#797593) lightened to a card background
  planCardUnstarted: "#dde1de", // pine (#286983) lightened to a card background
  planCardStarted: "#f8e8d3", // gold (#ea9d34) lightened to a card background
  planCardComplete: "#e3e7e2", // foam (#56949f) lightened to a card background
  planCardOutside: "#f2e9e1", // overlay
  planCardFaded: "#f2e9e1", // overlay
  planCardSelected: "#dfdad9", // highlight med
  planFaded: "#898498", // muted (#9893a5) darkened to meet the contrast check
  planReady: "#286983", // pine
  planBlocked: "#b4637a", // love
  planNeeds: "#c95751", // rose (#d7827e) darkened to meet the contrast check
  planUnblocks: "#8a72a4", // iris (#907aa9) darkened to meet the contrast check
  diagramFaded: "#898498", // muted (#9893a5) darkened to meet the contrast check
  syntaxKeyword: "#286983", // pine
  syntaxString: "#b06d12", // gold (#ea9d34) darkened to meet the contrast check
  syntaxEscape: "#286983", // pine
  syntaxComment: "#797593", // subtle
  syntaxNumber: "#b06d12", // gold (#ea9d34) darkened to meet the contrast check
  syntaxFunction: "#ca5953", // rose (#d7827e) darkened to meet the contrast check
  syntaxType: "#4d858e", // foam (#56949f) darkened to meet the contrast check
  syntaxProperty: "#4d858e", // foam (#56949f) darkened to meet the contrast check
  syntaxParameter: "#8c4459", // love (#b4637a) darkened to set it apart from rose
  syntaxOperator: "#797593", // subtle
  syntaxPunctuation: "#797593", // subtle
  syntaxHeading: "#4d858e", // foam (#56949f) darkened to meet the contrast check
  syntaxLink: "#8a72a4", // iris (#907aa9) darkened to meet the contrast check
  syntaxInserted: "#4c838d", // foam (#56949f) darkened to meet the contrast check
  syntaxDeleted: "#b4637a", // love
  iconFolder: "#b06d12", // gold (#ea9d34) darkened to meet the non-text contrast check
  iconPage: "#286983", // pine
});
