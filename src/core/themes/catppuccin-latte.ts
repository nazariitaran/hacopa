// From the Catppuccin palette v1.7.1, the Latte flavour: github.com/catppuccin/palette
import { defineTheme } from "./tokens.ts";

export const CATPPUCCIN_LATTE = defineTheme("catppuccin-latte", "light", {
  background: "#eff1f5", // base
  surface: "#e6e9ef", // mantle
  border: "#9ca0b0", // overlay 0
  text: "#4c4f69", // text
  mutedText: "#6c6f85", // subtext 0
  accent: "#1e66f5", // blue
  focus: "#8839ef", // mauve
  selection: "#ccd0da", // surface 0
  statusBacklog: "#7c7f93", // overlay 2
  statusUnstarted: "#1e66f5", // blue
  statusStarted: "#c27b19", // yellow (#df8e1d) darkened to meet the contrast check
  statusComplete: "#3f9e2b", // green (#40a02b) darkened to meet the contrast check
  error: "#d20f39", // red
  warning: "#f15901", // peach (#fe640b) darkened to meet the contrast check
  success: "#3f9e2b", // green (#40a02b) darkened to meet the contrast check
});
