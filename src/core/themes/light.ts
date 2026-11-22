import { defineTheme } from "./tokens.ts";

export const LIGHT = defineTheme("light", "light", {
  background: "#fbfaf7",
  surface: "#efede8",
  border: "#b5b0a6",
  text: "#22252b",
  mutedText: "#656b76",
  accent: "#1d6cae",
  focus: "#7449c4",
  selection: "#cddff2",
  statusBacklog: "#6a707b",
  statusUnstarted: "#2e68b0",
  statusStarted: "#9a5f00",
  statusComplete: "#2c7a3d",
  error: "#bf3636",
  warning: "#975f00",
  success: "#2c7a3d",
});
