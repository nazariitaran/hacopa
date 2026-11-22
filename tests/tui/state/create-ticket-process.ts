// Another process writing the same data folder: it creates one ticket through the service.
// Usage: bun create-ticket-process.ts <project name> <title>, with HACOPA_HOME set.
import { openProject, resolveProject } from "../../../src/service/projects.ts";
import { createTicket } from "../../../src/service/tickets.ts";

const [name, title] = process.argv.slice(2);
if (name === undefined || title === undefined) throw new Error("usage: <project name> <title>");
const project = await openProject(
  resolveProject({ cwd: process.cwd(), env: process.env, project: name }),
  process.env,
);
try {
  const ticket = await createTicket(project, { title });
  process.stdout.write(`${ticket.id}\n`);
} finally {
  await project.close();
}
