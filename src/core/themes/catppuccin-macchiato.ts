// From the Catppuccin palette v1.7.1, the Macchiato flavour: github.com/catppuccin/palette
import { defineTheme } from "./tokens.ts";

export const CATPPUCCIN_MACCHIATO = defineTheme("catppuccin-macchiato", "dark", {
  background: "#24273a", // base
  surface: "#363a4f", // surface 0
  codeLabel: "#444e6b", // blue (#8aadf4) darkened to a tag background
  border: "#6e738d", // overlay 0
  fieldBorder: "#8087a2", // overlay 1
  text: "#cad3f5", // text
  mutedText: "#a5adcb", // subtext 0
  accent: "#8aadf4", // blue
  focus: "#c6a0f6", // mauve
  selection: "#494d64", // surface 1
  commentHighlight: "#4e3e1d", // yellow (#eed49f) darkened to a highlight background
  commentActive: "#70442b", // peach (#f5a97f) darkened to a highlight background
  searchMatch: "#204e52", // teal (#8bd5ca) darkened to a highlight background
  searchActive: "#f5a97f", // peach
  caret: "#f0c6c6", // flamingo
  statusBacklog: "#a5adcb", // subtext 0
  statusUnstarted: "#8aadf4", // blue
  statusStarted: "#eed49f", // yellow
  statusComplete: "#a6da95", // green
  error: "#ed8796", // red
  warning: "#f5a97f", // peach
  success: "#a6da95", // green
  planCardBacklog: "#3a3e53", // overlay 2 (#939ab7) darkened to a card background
  planCardUnstarted: "#38425f", // blue (#8aadf4) darkened to a card background
  planCardStarted: "#4c4a4e", // yellow (#eed49f) darkened to a card background
  planCardComplete: "#3e4b4c", // green (#a6da95) darkened to a card background
  planCardOutside: "#181926", // crust
  planCardFaded: "#181926", // crust
  planCardSelected: "#494d64", // surface 1
  planFaded: "#8087a2", // overlay 1
  planReady: "#8aadf4", // blue
  planBlocked: "#ed8796", // red
  planNeeds: "#f5a97f", // peach
  planUnblocks: "#c6a0f6", // mauve
  diagramFaded: "#8087a2", // overlay 1
  syntaxKeyword: "#c6a0f6", // mauve
  syntaxString: "#a6da95", // green
  syntaxEscape: "#f5bde6", // pink
  syntaxComment: "#a5adcb", // subtext 0
  syntaxNumber: "#f5a97f", // peach
  syntaxFunction: "#8aadf4", // blue
  syntaxType: "#eed49f", // yellow
  syntaxProperty: "#b7bdf8", // lavender
  syntaxParameter: "#ed8796", // red
  syntaxOperator: "#91d7e3", // sky
  syntaxPunctuation: "#a5adcb", // subtext 0
  syntaxHeading: "#ed8796", // red
  syntaxLink: "#f4dbd6", // rosewater
  syntaxInserted: "#a6da95", // green
  syntaxDeleted: "#ed8796", // red
  iconFolder: "#eed49f", // yellow
  iconPage: "#7dc4e4", // sapphire
});
