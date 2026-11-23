// From GitHub's Primer primitives v10.3.4, the default dark theme: github.com/primer/primitives
import { defineTheme } from "./tokens.ts";

export const GITHUB_DARK = defineTheme("github-dark", "dark", {
  background: "#0d1117", // bgColor-default
  surface: "#151b23", // bgColor-muted
  border: "#3d444d", // borderColor-default
  text: "#f0f6fc", // fgColor-default
  mutedText: "#9198a1", // fgColor-muted
  accent: "#4493f8", // fgColor-accent
  focus: "#ab7df8", // fgColor-done
  selection: "#2a313c", // control-bgColor-active, a selected button's background
  statusBacklog: "#9198a1", // fgColor-neutral
  statusUnstarted: "#4493f8", // fgColor-accent
  statusStarted: "#d29922", // fgColor-attention
  statusComplete: "#3fb950", // fgColor-success
  error: "#f85149", // fgColor-danger
  warning: "#db6d28", // fgColor-severe
  success: "#3fb950", // fgColor-success
});
