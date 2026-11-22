import { isProjectId } from "../../src/core/ids.ts";
import { handleFor, type ProjectHandle } from "../../src/service/handle.ts";
import { createProjectDatabase } from "../../src/store/sqlite/sqlite-store.ts";
import { newProject } from "../store/contract/helpers.ts";

/** Runs `use` on a handle to a new project and closes it after. */
export async function withProject(use: (project: ProjectHandle) => Promise<void>): Promise<void> {
  const record = newProject();
  if (!isProjectId(record.id)) throw new Error("a new project id is malformed");
  const project = handleFor(record.id, record.name, await createProjectDatabase(record));
  try {
    await use(project);
  } finally {
    await project.close();
  }
}
