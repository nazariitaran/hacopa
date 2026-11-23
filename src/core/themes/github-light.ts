// From GitHub's Primer primitives v10.3.4, the default light theme: github.com/primer/primitives
import { defineTheme } from "./tokens.ts";

export const GITHUB_LIGHT = defineTheme("github-light", "light", {
  background: "#ffffff", // bgColor-default
  surface: "#f6f8fa", // bgColor-muted
  border: "#d1d9e0", // borderColor-default
  text: "#1f2328", // fgColor-default
  mutedText: "#59636e", // fgColor-muted
  accent: "#0969da", // fgColor-accent
  focus: "#8250df", // fgColor-done
  selection: "#ddf4ff", // bgColor-accent-muted
  statusBacklog: "#59636e", // fgColor-neutral
  statusUnstarted: "#0969da", // fgColor-accent
  statusStarted: "#9a6700", // fgColor-attention
  statusComplete: "#1a7f37", // fgColor-success
  error: "#d1242f", // fgColor-danger
  warning: "#bc4c00", // fgColor-severe
  success: "#1a7f37", // fgColor-success
});
