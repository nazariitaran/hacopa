// From GitHub's Primer primitives v10.3.4, the default light theme: github.com/primer/primitives
import { defineTheme } from "./tokens.ts";

export const GITHUB_LIGHT = defineTheme("github-light", "light", {
  background: "#ffffff", // bgColor-default
  surface: "#f6f8fa", // bgColor-muted
  border: "#d1d9e0", // borderColor-default
  text: "#1f2328", // fgColor-default
  mutedText: "#59636e", // fgColor-muted
  accent: "#0969da", // fgColor-accent
  focus: "#8250df", // fgColor-done
  selection: "#ddf4ff", // bgColor-accent-muted
  commentHighlight: "#fff8c5", // bgColor-attention-muted
  commentActive: "#fae17d", // yellow-1
  caret: "#25292e", // bgColor-emphasis
  statusBacklog: "#59636e", // fgColor-neutral
  statusUnstarted: "#0969da", // fgColor-accent
  statusStarted: "#9a6700", // fgColor-attention
  statusComplete: "#1a7f37", // fgColor-success
  error: "#d1242f", // fgColor-danger
  warning: "#bc4c00", // fgColor-severe
  success: "#1a7f37", // fgColor-success
  syntaxKeyword: "#cf222e", // prettylights-syntax-keyword
  syntaxString: "#0a3069", // prettylights-syntax-string
  syntaxEscape: "#116329", // prettylights-syntax-string-regexp
  syntaxComment: "#59636e", // prettylights-syntax-comment
  syntaxNumber: "#0550ae", // prettylights-syntax-constant
  syntaxFunction: "#6639ba", // prettylights-syntax-entity
  syntaxType: "#953800", // prettylights-syntax-variable
  syntaxProperty: "#0550ae", // prettylights-syntax-constant
  syntaxOperator: "#cf222e", // prettylights-syntax-keyword
  syntaxPunctuation: "#1f2328", // fgColor-default
  syntaxHeading: "#0550ae", // prettylights-syntax-markup-heading
  syntaxLink: "#0a3069", // prettylights-syntax-string
});
