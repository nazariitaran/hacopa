// From the original Monokai palette by Wimer Hazenberg, as in its Monokai.tmTheme.
import { defineTheme } from "./tokens.ts";

export const MONOKAI = defineTheme("monokai", "dark", {
  background: "#272822", // background
  surface: "#3e3d32", // line highlight
  codeLabel: "#44544e", // blue (#66d9ef) darkened to a tag background
  border: "#75715e", // comment
  fieldBorder: "#8a8776", // comment (#75715e) lightened to meet the non-text contrast check
  text: "#f8f8f2", // foreground
  mutedText: "#98947f", // comment (#75715e) lightened to meet the contrast check
  accent: "#66d9ef", // blue
  focus: "#ae81ff", // purple
  selection: "#49483e", // selection
  commentHighlight: "#453b16", // yellow (#e6db74) darkened to meet the contrast check
  commentActive: "#573912", // orange (#fd971f) darkened to meet the contrast check
  searchMatch: "#20484e", // blue (#66d9ef) darkened to a highlight background
  searchActive: "#fd971f", // orange
  caret: "#f8f8f0", // caret
  statusBacklog: "#98947f", // comment (#75715e) lightened to meet the contrast check
  statusUnstarted: "#66d9ef", // blue
  statusStarted: "#e6db74", // yellow
  statusComplete: "#a6e22e", // green
  error: "#fa5792", // pink (#f92672) lightened to meet the contrast check
  warning: "#fd971f", // orange
  success: "#a6e22e", // green
  planCardBacklog: "#37372e", // comment (#75715e) darkened to a card background
  planCardUnstarted: "#344b4b", // blue (#66d9ef) darkened to a card background
  planCardStarted: "#494831", // yellow (#e6db74) darkened to a card background
  planCardComplete: "#3f4b24", // green (#a6e22e) darkened to a card background
  planCardOutside: "#1e1f1a", // background (#272822) darkened to set a card apart from both lanes
  planCardFaded: "#1e1f1a", // background (#272822) darkened to set a card apart from both lanes
  planCardSelected: "#49483e", // selection
  planFaded: "#8a8776", // comment (#75715e) lightened to meet the contrast check
  planReady: "#66d9ef", // blue
  planBlocked: "#fa5792", // pink (#f92672) lightened to meet the contrast check
  planNeeds: "#fd971f", // orange
  planUnblocks: "#ae81ff", // purple
  diagramFaded: "#8a8776", // comment (#75715e) lightened to meet the contrast check
  syntaxKeyword: "#fa5792", // pink (#f92672) lightened to meet the contrast check
  syntaxString: "#e6db74", // yellow
  syntaxEscape: "#ae81ff", // purple
  syntaxComment: "#98947f", // comment (#75715e) lightened to meet the contrast check
  syntaxNumber: "#ae81ff", // purple
  syntaxFunction: "#a6e22e", // green
  syntaxType: "#66d9ef", // blue
  syntaxProperty: "#fd971f", // orange
  syntaxParameter: "#66d9ef", // blue
  syntaxOperator: "#fa5792", // pink (#f92672) lightened to meet the contrast check
  syntaxPunctuation: "#f8f8f2", // foreground
  syntaxHeading: "#fd971f", // orange
  syntaxLink: "#66d9ef", // blue
  syntaxInserted: "#a6e22e", // green
  syntaxDeleted: "#fa5792", // pink (#f92672) lightened to meet the contrast check
  iconFolder: "#e6db74", // yellow
  iconPage: "#66d9ef", // blue
});
