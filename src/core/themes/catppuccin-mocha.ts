// From the Catppuccin palette v1.7.1, the Mocha flavour: github.com/catppuccin/palette
import { defineTheme } from "./tokens.ts";

export const CATPPUCCIN_MOCHA = defineTheme("catppuccin-mocha", "dark", {
  background: "#1e1e2e", // base
  surface: "#313244", // surface 0
  codeLabel: "#3f4761", // blue (#89b4fa) darkened to a tag background
  border: "#6c7086", // overlay 0
  fieldBorder: "#7f849c", // overlay 1
  text: "#cdd6f4", // text
  mutedText: "#a6adc8", // subtext 0
  accent: "#89b4fa", // blue
  focus: "#cba6f7", // mauve
  selection: "#45475a", // surface 1
  commentHighlight: "#3d382c", // yellow (#f9e2af) darkened to meet the contrast check
  commentActive: "#594834", // peach (#fab387) darkened to meet the contrast check
  searchMatch: "#1b484a", // teal (#94e2d5) darkened to a highlight background
  searchActive: "#fab387", // peach
  caret: "#f2cdcd", // flamingo
  statusBacklog: "#9399b2", // overlay 2
  statusUnstarted: "#89b4fa", // blue
  statusStarted: "#f9e2af", // yellow
  statusComplete: "#a6e3a1", // green
  error: "#f38ba8", // red
  warning: "#fab387", // peach
  success: "#a6e3a1", // green
  planCardBacklog: "#353748", // overlay 2 (#9399b2) darkened to a card background
  planCardUnstarted: "#333c57", // blue (#89b4fa) darkened to a card background
  planCardStarted: "#4a4548", // yellow (#f9e2af) darkened to a card background
  planCardComplete: "#394545", // green (#a6e3a1) darkened to a card background
  planCardOutside: "#11111b", // crust
  planCardFaded: "#11111b", // crust
  planCardSelected: "#45475a", // surface 1
  planFaded: "#777b92", // overlay 0 (#6c7086) lightened to meet the contrast check
  planReady: "#89b4fa", // blue
  planBlocked: "#f38ba8", // red
  planNeeds: "#fab387", // peach
  planUnblocks: "#cba6f7", // mauve
  diagramFaded: "#777b92", // overlay 0 (#6c7086) lightened to meet the contrast check
  syntaxKeyword: "#cba6f7", // mauve
  syntaxString: "#a6e3a1", // green
  syntaxEscape: "#f5c2e7", // pink
  syntaxComment: "#9399b2", // overlay 2
  syntaxNumber: "#fab387", // peach
  syntaxFunction: "#89b4fa", // blue
  syntaxType: "#f9e2af", // yellow
  syntaxProperty: "#b4befe", // lavender
  syntaxParameter: "#f38ba8", // red
  syntaxOperator: "#89dceb", // sky
  syntaxPunctuation: "#9399b2", // overlay 2
  syntaxHeading: "#f38ba8", // red
  syntaxLink: "#f5e0dc", // rosewater
  syntaxInserted: "#a6e3a1", // green
  syntaxDeleted: "#f38ba8", // red
  iconFolder: "#f9e2af", // yellow
  iconPage: "#74c7ec", // sapphire
});
