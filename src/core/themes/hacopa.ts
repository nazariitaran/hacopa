// Official hacopa brand theme, derived from the hacopa logo palette.
import { defineTheme } from "./tokens.ts";

export const HACOPA = defineTheme("hacopa", "dark", {
  background: "#0b1019", // logo midnight canvas (#090d15–#0e1624)
  surface: "#131c2b", // logo center glow (#0e1624) lifted for panels and code blocks
  codeLabel: "#143749", // logo left-wing electric cyan (#00e5ff–#00b4d8) darkened to a tag background
  border: "#24344c", // subtle midnight navy border
  fieldBorder: "#5c7190", // slate-blue field border meeting the 3:1 non-text check
  text: "#edf2f8", // logo wordmark (#f5f7fa) slightly softened for reading
  mutedText: "#8c9eb5", // cool slate-blue secondary text
  accent: "#1cd0f0", // logo left-wing electric cyan (#00e5ff–#00b4d8)
  focus: "#1ee082", // logo right-wing emerald (#00e676–#00b853)
  selection: "#16334a", // logo deep cerulean (#0080b0) darkened into background
  commentHighlight: "#2d2515", // logo bridge amber (#ff9e00) darkened to a highlight background
  commentActive: "#473517", // logo bridge amber (#ff9e00) darkened to an active highlight
  searchMatch: "#0e453e", // logo aqua-emerald darkened to a search highlight
  searchActive: "#ffae2b", // logo bridge amber (#ff9e00) lifted for legibility
  caret: "#6ef3ec", // logo glowing cursor bar (#9effff–#4de8e0)
  statusBacklog: "#8c9eb5", // slate grey
  statusUnstarted: "#4db8ff", // cerulean sky blue
  statusStarted: "#ffae2b", // logo bridge amber (#ff9e00) lifted for legibility
  statusComplete: "#2fd67b", // logo right-wing emerald
  error: "#ff6b7a", // coral-red
  warning: "#ff9e2c", // logo bridge amber (#ff9e00)
  success: "#2fd67b", // logo right-wing emerald
  planCardBacklog: "#1a2333", // backlog slate darkened to a card background
  planCardUnstarted: "#132a3e", // unstarted cerulean darkened to a card background
  planCardStarted: "#2f2618", // started amber darkened to a card background
  planCardComplete: "#112d24", // complete emerald darkened to a card background
  planCardOutside: "#070a0f", // logo outer void (#070a0f)
  planCardFaded: "#070a0f", // logo outer void (#070a0f)
  planCardSelected: "#16334a", // selection
  planFaded: "#637792", // faint slate fainter than mutedText
  planReady: "#4db8ff", // cerulean sky blue
  planBlocked: "#ff6b7a", // coral-red
  planNeeds: "#ff9e2c", // logo bridge amber
  planUnblocks: "#b794ff", // cool lavender-violet
  diagramFaded: "#637792", // faint slate fainter than mutedText
  syntaxKeyword: "#b794ff", // cool lavender-violet
  syntaxString: "#3ce38a", // logo vivid emerald
  syntaxEscape: "#6ef3ec", // logo ice aqua
  syntaxComment: "#7e92ad", // cool slate
  syntaxNumber: "#ffab36", // logo bridge amber
  syntaxFunction: "#22d8f6", // logo electric cyan
  syntaxType: "#ffd166", // warm gold
  syntaxProperty: "#6ee7e0", // logo aqua-teal
  syntaxParameter: "#ff79c6", // hot pink
  syntaxOperator: "#7cc4ff", // bright sky blue
  syntaxPunctuation: "#9fb1c8", // silver-blue
  syntaxHeading: "#22d8f6", // logo electric cyan
  syntaxLink: "#4de8e0", // logo aqua
  syntaxInserted: "#2fd67b", // logo emerald
  syntaxDeleted: "#ff6b7a", // coral-red
  iconFolder: "#ffae2b", // logo bridge amber-gold
  iconPage: "#22d8f6", // logo electric cyan
});
