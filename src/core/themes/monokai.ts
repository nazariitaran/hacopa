// From the original Monokai palette by Wimer Hazenberg, as in its Monokai.tmTheme.
import { defineTheme } from "./tokens.ts";

export const MONOKAI = defineTheme("monokai", "dark", {
  background: "#272822", // background
  surface: "#3e3d32", // line highlight
  border: "#75715e", // comment
  text: "#f8f8f2", // foreground
  mutedText: "#98947f", // comment (#75715e) lightened to meet the contrast check
  accent: "#66d9ef", // blue
  focus: "#ae81ff", // purple
  selection: "#49483e", // selection
  commentHighlight: "#453b16", // yellow (#e6db74) darkened to meet the contrast check
  commentActive: "#573912", // orange (#fd971f) darkened to meet the contrast check
  caret: "#f8f8f0", // caret
  statusBacklog: "#98947f", // comment (#75715e) lightened to meet the contrast check
  statusUnstarted: "#66d9ef", // blue
  statusStarted: "#e6db74", // yellow
  statusComplete: "#a6e22e", // green
  error: "#fa5792", // pink (#f92672) lightened to meet the contrast check
  warning: "#fd971f", // orange
  success: "#a6e22e", // green
  syntaxKeyword: "#fa5792", // pink (#f92672) lightened to meet the contrast check
  syntaxString: "#e6db74", // yellow
  syntaxEscape: "#ae81ff", // purple
  syntaxComment: "#98947f", // comment (#75715e) lightened to meet the contrast check
  syntaxNumber: "#ae81ff", // purple
  syntaxFunction: "#a6e22e", // green
  syntaxType: "#66d9ef", // blue
  syntaxProperty: "#fd971f", // orange
  syntaxOperator: "#fa5792", // pink (#f92672) lightened to meet the contrast check
  syntaxPunctuation: "#f8f8f2", // foreground
  syntaxHeading: "#fd971f", // orange
  syntaxLink: "#66d9ef", // blue
});
