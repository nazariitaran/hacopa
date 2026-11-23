// hacopa's own: text at least 7:1 on the background, the surface and the selection, and every
// other colour at least 4.5:1 on the background.
import { defineTheme } from "./tokens.ts";

export const HIGH_CONTRAST_LIGHT = defineTheme("high-contrast-light", "light", {
  background: "#ffffff",
  surface: "#ebebeb",
  border: "#595959",
  text: "#000000",
  mutedText: "#4d4d4d",
  accent: "#0050b3",
  focus: "#8a00b8",
  selection: "#b3d4ff",
  statusBacklog: "#575757",
  statusUnstarted: "#0050b3",
  statusStarted: "#7a5200",
  statusComplete: "#0f6b26",
  error: "#b00020",
  warning: "#a33f00",
  success: "#0f6b26",
});
