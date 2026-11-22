import { listProjects } from "../service/projects.ts";
import type { Call, CommandOutput } from "./registry.ts";

/** One line per project: its id, its name and its folders. */
export function projectList(call: Call): CommandOutput {
  const projects = listProjects(call.env);
  const lines = projects.map((p) => [p.id, p.name, ...p.folders].join("  "));
  return { value: projects, text: lines.join("\n") };
}
