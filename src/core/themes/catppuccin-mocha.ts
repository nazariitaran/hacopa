// From the Catppuccin palette v1.7.1, the Mocha flavour: github.com/catppuccin/palette
import { defineTheme } from "./tokens.ts";

export const CATPPUCCIN_MOCHA = defineTheme("catppuccin-mocha", "dark", {
  background: "#1e1e2e", // base
  surface: "#313244", // surface 0
  border: "#6c7086", // overlay 0
  text: "#cdd6f4", // text
  mutedText: "#a6adc8", // subtext 0
  accent: "#89b4fa", // blue
  focus: "#cba6f7", // mauve
  selection: "#45475a", // surface 1
  statusBacklog: "#9399b2", // overlay 2
  statusUnstarted: "#89b4fa", // blue
  statusStarted: "#f9e2af", // yellow
  statusComplete: "#a6e3a1", // green
  error: "#f38ba8", // red
  warning: "#fab387", // peach
  success: "#a6e3a1", // green
});
