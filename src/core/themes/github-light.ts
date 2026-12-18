// From GitHub's Primer primitives v10.3.4, the default light theme: github.com/primer/primitives
import { defineTheme } from "./tokens.ts";

export const GITHUB_LIGHT = defineTheme("github-light", "light", {
  background: "#ffffff", // bgColor-default
  surface: "#eaeef2", // bgColor-neutral-muted (replaces bgColor-muted #f6f8fa for visibility on white)
  codeLabel: "#b6cfec", // fgColor-accent (#0969da) lightened to a tag background
  border: "#d1d9e0", // borderColor-default
  fieldBorder: "#808a97", // borderColor-emphasis (#818b98) darkened to meet the non-text contrast check
  text: "#1f2328", // fgColor-default
  mutedText: "#59636e", // fgColor-muted
  accent: "#0969da", // fgColor-accent
  focus: "#8250df", // fgColor-done
  selection: "#b6e3ff", // blue-1 (replaces bgColor-accent-muted #ddf4ff for visibility on white)
  commentHighlight: "#fff8c5", // bgColor-attention-muted
  commentActive: "#fae17d", // yellow-1
  searchMatch: "#a8e8ce", // fgColor-success (#1a7f37) lightened to a highlight background
  searchActive: "#bc4c00", // fgColor-severe
  caret: "#25292e", // bgColor-emphasis
  statusBacklog: "#59636e", // fgColor-neutral
  statusUnstarted: "#0969da", // fgColor-accent
  statusStarted: "#9a6700", // fgColor-attention
  statusComplete: "#1a7f37", // fgColor-success
  error: "#d1242f", // fgColor-danger
  warning: "#bc4c00", // fgColor-severe
  success: "#1a7f37", // fgColor-success
  planCardBacklog: "#e8e9eb", // fgColor-neutral (#59636e) lightened to a card background
  planCardUnstarted: "#ddeafa", // fgColor-accent (#0969da) lightened to a card background
  planCardStarted: "#f1eadb", // fgColor-attention (#9a6700) lightened to a card background
  planCardComplete: "#dfede3", // fgColor-success (#1a7f37) lightened to a card background
  planCardOutside: "#e6eaef", // bgColor-muted (#f6f8fa) darkened to set a card apart from both lanes
  planCardFaded: "#e6eaef", // bgColor-muted (#f6f8fa) darkened to set a card apart from both lanes
  planCardSelected: "#b6e3ff", // blue-1 (replaces bgColor-accent-muted #ddf4ff for visibility on white)
  planFaded: "#7d8794", // borderColor-emphasis (#818b98) darkened to meet the contrast check
  planReady: "#0969da", // fgColor-accent
  planBlocked: "#d1242f", // fgColor-danger
  planNeeds: "#bc4c00", // fgColor-severe
  planUnblocks: "#8250df", // fgColor-done
  diagramFaded: "#7d8794", // borderColor-emphasis (#818b98) darkened to meet the contrast check
  syntaxKeyword: "#cf222e", // prettylights-syntax-keyword
  syntaxString: "#0a3069", // prettylights-syntax-string
  syntaxEscape: "#116329", // prettylights-syntax-string-regexp
  syntaxComment: "#59636e", // prettylights-syntax-comment
  syntaxNumber: "#0550ae", // prettylights-syntax-constant
  syntaxFunction: "#6639ba", // prettylights-syntax-entity
  syntaxType: "#953800", // prettylights-syntax-variable
  syntaxProperty: "#0550ae", // prettylights-syntax-constant
  syntaxParameter: "#116329", // prettylights-syntax-string-regexp
  syntaxOperator: "#cf222e", // prettylights-syntax-keyword
  syntaxPunctuation: "#1f2328", // fgColor-default
  syntaxHeading: "#0550ae", // prettylights-syntax-markup-heading
  syntaxLink: "#0a3069", // prettylights-syntax-string
  syntaxInserted: "#1a7f37", // fgColor-success
  syntaxDeleted: "#d1242f", // fgColor-danger
  iconFolder: "#9a6700", // fgColor-attention
  iconPage: "#0550ae", // prettylights-syntax-constant
});
