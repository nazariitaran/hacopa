// From the original Monokai palette by Wimer Hazenberg, as in its Monokai.tmTheme.
import { defineTheme } from "./tokens.ts";

export const MONOKAI = defineTheme("monokai", "dark", {
  background: "#272822", // background
  surface: "#3e3d32", // line highlight
  border: "#75715e", // comment
  text: "#f8f8f2", // foreground
  mutedText: "#75715e", // comment
  accent: "#66d9ef", // blue
  focus: "#ae81ff", // purple
  selection: "#49483e", // selection
  statusBacklog: "#75715e", // comment
  statusUnstarted: "#66d9ef", // blue
  statusStarted: "#e6db74", // yellow
  statusComplete: "#a6e22e", // green
  error: "#f92672", // pink
  warning: "#fd971f", // orange
  success: "#a6e22e", // green
});
