import { createProject, linkFolder } from "../service/projects.ts";
import { usageError } from "./args.ts";
import type { Call, CommandOutput } from "./registry.ts";

export async function init(call: Call): Promise<CommandOutput> {
  if (call.project !== undefined) {
    throw usageError("init takes --name or --link, not --project", ["init"], { flag: "--project" });
  }
  const name = call.string("name");
  const link = call.string("link");
  if (name !== undefined && link !== undefined) {
    throw usageError("--name and --link cannot be used together", ["init"], {
      flags: ["--name", "--link"],
    });
  }
  const place = { cwd: call.cwd, env: call.env };
  if (link !== undefined) {
    const { project, folder } = linkFolder({ ...place, project: link });
    call.log.setProject(project.id);
    return {
      value: project,
      text: `${folder} now opens project "${project.name}" (${project.id})`,
    };
  }
  const { project, folder } = await createProject({ ...place, name });
  call.log.setProject(project.id);
  return {
    value: project,
    text: `created project "${project.name}" (${project.id}) for ${folder}`,
  };
}
