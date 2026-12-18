// From the gruvbox palette v3.0.1-rc.0, light mode, medium contrast: github.com/morhetz/gruvbox
import { defineTheme } from "./tokens.ts";

export const GRUVBOX_LIGHT = defineTheme("gruvbox-light", "light", {
  background: "#fbf1c7", // bg0
  surface: "#ebdbb2", // bg1
  codeLabel: "#b9c1a5", // faded blue (#076678) lightened to a tag background
  border: "#bdae93", // bg3
  fieldBorder: "#7c6f64", // fg4
  text: "#3c3836", // fg1
  mutedText: "#665c54", // fg3
  accent: "#076678", // faded blue
  focus: "#8f3f71", // faded purple
  selection: "#d5c4a1", // bg2
  commentHighlight: "#ece0cc", // faded yellow (#b57614) lightened to a highlight background
  commentActive: "#e1c0b0", // faded orange (#af3a03) lightened to a highlight background
  searchMatch: "#d5e8cf", // faded aqua (#427b58) lightened to a highlight background
  searchActive: "#af3a03", // faded orange
  caret: "#282828", // fg0
  statusBacklog: "#665c54", // fg3
  statusUnstarted: "#076678", // faded blue
  statusStarted: "#956110", // faded yellow (#b57614) darkened to meet the contrast check
  statusComplete: "#74700d", // faded green (#79740e) darkened to meet the contrast check
  error: "#9d0006", // faded red
  warning: "#af3a03", // faded orange
  success: "#74700d", // faded green (#79740e) darkened to meet the contrast check
  planCardBacklog: "#ece2bb", // gray (#928374) lightened to a card background
  planCardUnstarted: "#d9debc", // faded blue (#076678) lightened to a card background
  planCardStarted: "#f1e0ae", // faded yellow (#b57614) lightened to a card background
  planCardComplete: "#e9e0ad", // faded green (#79740e) lightened to a card background
  planCardOutside: "#f9f5d7", // bg0_h
  planCardFaded: "#f9f5d7", // bg0_h
  planCardSelected: "#d5c4a1", // bg2
  planFaded: "#7c6f64", // fg4
  planReady: "#076678", // faded blue
  planBlocked: "#9d0006", // faded red
  planNeeds: "#af3a03", // faded orange
  planUnblocks: "#8f3f71", // faded purple
  diagramFaded: "#7c6f64", // fg4
  syntaxKeyword: "#9d0006", // faded red
  syntaxString: "#74700d", // faded green (#79740e) darkened to meet the contrast check
  syntaxEscape: "#af3a03", // faded orange
  syntaxComment: "#665c54", // fg3
  syntaxNumber: "#8f3f71", // faded purple
  syntaxFunction: "#74700d", // faded green (#79740e) darkened to meet the contrast check
  syntaxType: "#976311", // faded yellow (#b57614) darkened to meet the contrast check
  syntaxProperty: "#076678", // faded blue
  syntaxParameter: "#af3a03", // faded orange
  syntaxOperator: "#3c3836", // fg1
  syntaxPunctuation: "#665c54", // fg3
  syntaxHeading: "#74700d", // faded green (#79740e) darkened to meet the contrast check
  syntaxLink: "#8f3f71", // faded purple
  syntaxInserted: "#74700d", // faded green (#79740e) darkened to meet the contrast check
  syntaxDeleted: "#9d0006", // faded red
  iconFolder: "#956110", // faded yellow (#b57614) darkened to meet the non-text contrast check
  iconPage: "#076678", // faded blue
});
