// From the Nord palette v0.2.0: github.com/nordtheme/nord
import { defineTheme } from "./tokens.ts";

export const NORD = defineTheme("nord", "dark", {
  background: "#2e3440", // nord0
  surface: "#3b4252", // nord1
  codeLabel: "#485767", // nord8 (#88c0d0) darkened to a tag background
  border: "#4c566a", // nord3
  fieldBorder: "#818da5", // nord3 (#4c566a) lightened to meet the non-text contrast check
  text: "#d8dee9", // nord4
  mutedText: "#98a1b5", // nord3 (#4c566a) lightened to meet the contrast check
  accent: "#88c0d0", // nord8
  focus: "#b691af", // nord15 (#b48ead) lightened to meet the contrast check
  selection: "#434c5e", // nord2
  commentHighlight: "#594722", // nord13 (#ebcb8b) darkened to a highlight background
  commentActive: "#773f2d", // nord12 (#d08770) darkened to a highlight background
  searchMatch: "#295256", // nord7 (#8fbcbb) darkened to a highlight background
  searchActive: "#ebcb8b", // nord13
  caret: "#eceff4", // nord6
  statusBacklog: "#929cb1", // nord3 (#4c566a) lightened to meet the contrast check
  statusUnstarted: "#88c0d0", // nord8
  statusStarted: "#ebcb8b", // nord13
  statusComplete: "#a3be8c", // nord14
  error: "#cf8990", // nord11 (#bf616a) lightened to meet the contrast check
  warning: "#ebcb8b", // nord13
  success: "#a3be8c", // nord14
  planCardBacklog: "#343b48", // nord3 (#4c566a) darkened to a card background
  planCardUnstarted: "#40505d", // nord8 (#88c0d0) darkened to a card background
  planCardStarted: "#54524f", // nord13 (#ebcb8b) darkened to a card background
  planCardComplete: "#45504f", // nord14 (#a3be8c) darkened to a card background
  planCardOutside: "#252a34", // nord0 (#2e3440) darkened to set a card apart from both lanes
  planCardFaded: "#252a34", // nord0 (#2e3440) darkened to set a card apart from both lanes
  planCardSelected: "#434c5e", // nord2
  planFaded: "#818da5", // nord3 (#4c566a) lightened to meet the contrast check
  planReady: "#88c0d0", // nord8
  planBlocked: "#cf8990", // nord11 (#bf616a) lightened to meet the contrast check
  planNeeds: "#d4917c", // nord12 (#d08770) lightened to meet the contrast check
  planUnblocks: "#ba97b4", // nord15 (#b48ead) lightened to meet the contrast check
  diagramFaded: "#818da5", // nord3 (#4c566a) lightened to meet the contrast check
  syntaxKeyword: "#81a1c1", // nord9
  syntaxString: "#a3be8c", // nord14
  syntaxEscape: "#ebcb8b", // nord13
  syntaxComment: "#929cb1", // nord3 (#4c566a) lightened to meet the contrast check
  syntaxNumber: "#b691af", // nord15 (#b48ead) lightened to meet the contrast check
  syntaxFunction: "#88c0d0", // nord8
  syntaxType: "#8fbcbb", // nord7
  syntaxProperty: "#d8dee9", // nord4
  syntaxParameter: "#d4917c", // nord12 (#d08770) lightened to meet the contrast check
  syntaxOperator: "#81a1c1", // nord9
  syntaxPunctuation: "#eceff4", // nord6
  syntaxHeading: "#88c0d0", // nord8
  syntaxLink: "#88c0d0", // nord8
  syntaxInserted: "#a3be8c", // nord14
  syntaxDeleted: "#cf8990", // nord11 (#bf616a) lightened to meet the contrast check
  iconFolder: "#ebcb8b", // nord13
  iconPage: "#88c0d0", // nord8
});
