// From GitHub's Primer primitives v10.3.4, the default dark theme: github.com/primer/primitives
import { defineTheme } from "./tokens.ts";

export const GITHUB_DARK = defineTheme("github-dark", "dark", {
  background: "#0d1117", // bgColor-default
  surface: "#151b23", // bgColor-muted
  codeLabel: "#1e334e", // fgColor-accent (#4493f8) darkened to a tag background
  border: "#3d444d", // borderColor-default
  fieldBorder: "#656c76", // borderColor-emphasis
  text: "#f0f6fc", // fgColor-default
  mutedText: "#9198a1", // fgColor-muted
  accent: "#4493f8", // fgColor-accent
  focus: "#ab7df8", // fgColor-done
  selection: "#2a313c", // control-bgColor-active, a selected button's background
  commentHighlight: "#261f0e", // bgColor-attention-muted (#bb8009) darkened over bgColor-default
  commentActive: "#382609", // fgColor-attention (#d29922) darkened to meet the contrast check
  searchMatch: "#0d3035", // teal darkened to a highlight background
  searchActive: "#e3b341", // yellow-2
  caret: "#58a6ff", // blue-3
  statusBacklog: "#9198a1", // fgColor-neutral
  statusUnstarted: "#4493f8", // fgColor-accent
  statusStarted: "#d29922", // fgColor-attention
  statusComplete: "#3fb950", // fgColor-success
  error: "#f85149", // fgColor-danger
  warning: "#db6d28", // fgColor-severe
  success: "#3fb950", // fgColor-success
  planCardBacklog: "#272c33", // fgColor-neutral (#9198a1) darkened to a card background
  planCardUnstarted: "#182b44", // fgColor-accent (#4493f8) darkened to a card background
  planCardStarted: "#342c19", // fgColor-attention (#d29922) darkened to a card background
  planCardComplete: "#173322", // fgColor-success (#3fb950) darkened to a card background
  planCardOutside: "#010409", // bgColor-inset
  planCardFaded: "#010409", // bgColor-inset
  planCardSelected: "#2a313c", // control-bgColor-active, a selected button's background
  planFaded: "#656c76", // borderColor-emphasis
  planReady: "#4493f8", // fgColor-accent
  planBlocked: "#f85149", // fgColor-danger
  planNeeds: "#db6d28", // fgColor-severe
  planUnblocks: "#ab7df8", // fgColor-done
  diagramFaded: "#656c76", // borderColor-emphasis
  syntaxKeyword: "#ff7b72", // prettylights-syntax-keyword
  syntaxString: "#a5d6ff", // prettylights-syntax-string
  syntaxEscape: "#7ee787", // prettylights-syntax-string-regexp
  syntaxComment: "#9198a1", // prettylights-syntax-comment
  syntaxNumber: "#79c0ff", // prettylights-syntax-constant
  syntaxFunction: "#d2a8ff", // prettylights-syntax-entity
  syntaxType: "#ffa657", // prettylights-syntax-variable
  syntaxProperty: "#79c0ff", // prettylights-syntax-constant
  syntaxParameter: "#7ee787", // prettylights-syntax-string-regexp
  syntaxOperator: "#ff7b72", // prettylights-syntax-keyword
  syntaxPunctuation: "#f0f6fc", // fgColor-default
  syntaxHeading: "#1f6feb", // prettylights-syntax-markup-heading
  syntaxLink: "#a5d6ff", // prettylights-syntax-string
  syntaxInserted: "#3fb950", // fgColor-success
  syntaxDeleted: "#f85149", // fgColor-danger
  iconFolder: "#d29922", // fgColor-attention
  iconPage: "#79c0ff", // prettylights-syntax-constant
});
