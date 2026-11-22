import { defineTheme } from "./tokens.ts";

export const DARK = defineTheme("dark", "dark", {
  background: "#16181d",
  surface: "#20232a",
  border: "#4a505e",
  text: "#d9dde4",
  mutedText: "#8b93a1",
  accent: "#5fb0de",
  focus: "#b39cf0",
  selection: "#2d4766",
  statusBacklog: "#8b93a1",
  statusUnstarted: "#78a6de",
  statusStarted: "#e0b25c",
  statusComplete: "#72bd84",
  error: "#ee7b7b",
  warning: "#e6a257",
  success: "#72bd84",
});
