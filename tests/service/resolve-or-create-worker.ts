import { resolveOrCreateProject } from "../../src/service/projects.ts";

const project = await resolveOrCreateProject({ cwd: process.cwd(), env: process.env });
process.stdout.write(JSON.stringify(project));
