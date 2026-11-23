// hacopa's own: text at least 7:1 on the background, the surface and the selection, and every
// other colour at least 4.5:1 on the background.
import { defineTheme } from "./tokens.ts";

export const HIGH_CONTRAST_DARK = defineTheme("high-contrast-dark", "dark", {
  background: "#000000",
  surface: "#1c1c1c",
  border: "#a6a6a6",
  text: "#ffffff",
  mutedText: "#c4c4c4",
  accent: "#4fc3ff",
  focus: "#ff8cf5",
  selection: "#00427a",
  statusBacklog: "#bdbdbd",
  statusUnstarted: "#7ab8ff",
  statusStarted: "#ffd33d",
  statusComplete: "#5eea8a",
  error: "#ff7070",
  warning: "#ffa64d",
  success: "#5eea8a",
});
