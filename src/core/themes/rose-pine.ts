// From the Rosé Pine palette v4.0.1, the main variant: github.com/rose-pine/palette
import { defineTheme } from "./tokens.ts";

export const ROSE_PINE = defineTheme("rose-pine", "dark", {
  background: "#191724", // base
  surface: "#1f1d2e", // surface
  codeLabel: "#27374b", // pine (#31748f) darkened to a tag background
  border: "#6e6a86", // muted
  fieldBorder: "#6e6a86", // muted
  text: "#e0def4", // text
  mutedText: "#9692ae", // subtle (#908caa) lightened to meet the contrast check
  accent: "#499ec1", // pine (#31748f) lightened to meet the contrast check
  focus: "#ebbcba", // rose
  selection: "#403d52", // highlight med
  commentHighlight: "#3f2f18", // gold (#f6c177) darkened to a highlight background
  commentActive: "#7a312e", // rose (#ebbcba) darkened to a highlight background
  searchMatch: "#1e414d", // foam (#9ccfd8) darkened to a highlight background
  searchActive: "#f6c177", // gold
  caret: "#e0def4", // text
  statusBacklog: "#9692ae", // subtle (#908caa) lightened to meet the contrast check
  statusUnstarted: "#499ec1", // pine (#31748f) lightened to meet the contrast check
  statusStarted: "#f6c177", // gold
  statusComplete: "#9ccfd8", // foam
  error: "#eb6f92", // love
  warning: "#f6c177", // gold
  success: "#9ccfd8", // foam
  planCardBacklog: "#312e3f", // subtle (#908caa) darkened to a card background
  planCardUnstarted: "#1e2a39", // pine (#31748f) darkened to a card background
  planCardStarted: "#453935", // gold (#f6c177) darkened to a card background
  planCardComplete: "#333c48", // foam (#9ccfd8) darkened to a card background
  planCardOutside: "#100f18", // base (#191724) darkened to set a card apart from both lanes
  planCardFaded: "#100f18", // base (#191724) darkened to set a card apart from both lanes
  planCardSelected: "#403d52", // highlight med
  planFaded: "#6e6a86", // muted
  planReady: "#499ec1", // pine (#31748f) lightened to meet the contrast check
  planBlocked: "#eb6f92", // love
  planNeeds: "#ebbcba", // rose
  planUnblocks: "#c4a7e7", // iris
  diagramFaded: "#6e6a86", // muted
  syntaxKeyword: "#499ec1", // pine (#31748f) lightened to meet the contrast check
  syntaxString: "#f6c177", // gold
  syntaxEscape: "#499ec1", // pine (#31748f) lightened to meet the contrast check
  syntaxComment: "#9692ae", // subtle (#908caa) lightened to meet the contrast check
  syntaxNumber: "#f6c177", // gold
  syntaxFunction: "#ebbcba", // rose
  syntaxType: "#9ccfd8", // foam
  syntaxProperty: "#9ccfd8", // foam
  syntaxParameter: "#eb6f92", // love
  syntaxOperator: "#9692ae", // subtle (#908caa) lightened to meet the contrast check
  syntaxPunctuation: "#9692ae", // subtle (#908caa) lightened to meet the contrast check
  syntaxHeading: "#9ccfd8", // foam
  syntaxLink: "#c4a7e7", // iris
  syntaxInserted: "#9ccfd8", // foam
  syntaxDeleted: "#eb6f92", // love
  iconFolder: "#f6c177", // gold
  iconPage: "#9ccfd8", // foam
});
