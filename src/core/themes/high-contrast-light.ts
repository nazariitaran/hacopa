// hacopa's own: text at least 7:1 and every other colour at least 4.5:1 on the background, the
// surface and the selection.
import { defineTheme } from "./tokens.ts";

export const HIGH_CONTRAST_LIGHT = defineTheme("high-contrast-light", "light", {
  background: "#ffffff",
  surface: "#ebebeb",
  border: "#595959",
  text: "#000000",
  mutedText: "#4d4d4d",
  accent: "#0050b3",
  focus: "#8a00b8",
  selection: "#c4ddff",
  statusBacklog: "#575757",
  statusUnstarted: "#0050b3",
  statusStarted: "#7a5200",
  statusComplete: "#0f6b26",
  error: "#b00020",
  warning: "#a33f00",
  success: "#0f6b26",
  syntaxKeyword: "#8a00b8",
  syntaxString: "#0f6b26",
  syntaxEscape: "#a33f00",
  syntaxComment: "#4d4d4d",
  syntaxNumber: "#7a5200",
  syntaxFunction: "#0050b3",
  syntaxType: "#6b3a00",
  syntaxProperty: "#005f6b",
  syntaxOperator: "#8a00b8",
  syntaxPunctuation: "#333333",
  syntaxHeading: "#0050b3",
  syntaxLink: "#0050b3",
});
