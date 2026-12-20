import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { TicketRecord } from "../core/entities/ticket.ts";
import { HacopaError } from "../core/errors.ts";
import type { ExportData } from "../core/markdown/export/context.ts";
import { exportMarkdown, exportTicketMarkdown } from "../core/markdown/export/export.ts";
import {
  type ExportRequirements,
  exportRequirements,
  mergeExportRequirements,
} from "../core/markdown/export/requirements.ts";
import { listTicketComments } from "../service/comments.ts";
import { getPage } from "../service/pages.ts";
import type { ProjectHandle } from "../service/projects.ts";
import { getTicket, listTickets } from "../service/tickets.ts";
import { usageError } from "./args.ts";
import { refId } from "./refs.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

/** Threshold above which a single `listTickets()` beats per-id lookups. */
const TICKET_LOOKUP_LIMIT = 20;

const OUTPUT_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  ENOENT: "the output folder does not exist",
  ENOTDIR: "a part of the output path is not a folder",
  EISDIR: "the output path is a folder, not a file",
  EACCES: "permission denied writing the output file",
  EPERM: "permission denied writing the output file",
  EROFS: "the output path is on a read-only file system",
  ENAMETOOLONG: "the output path is too long",
  ELOOP: "the output path has too many symbolic links",
  EINVAL: "the output path is not valid",
};

/** Rejects an empty or null-byte `--output` path before the project opens. */
export function checkExportOutput(line: CallLine, command: string): void {
  const output = line.string("output");
  if (output !== undefined && (output.trim() === "" || output.includes("\0"))) {
    throw usageError("--output takes a valid file path", command.split(" "), { flag: "--output" });
  }
}

async function loadExportData(
  project: ProjectHandle,
  reqs: ExportRequirements,
): Promise<ExportData> {
  const tickets = reqs.needsTickets ? await listTickets(project) : undefined;

  let ticketsById: Map<number, TicketRecord> | undefined;
  if (tickets === undefined && reqs.ticketIds.size > 0) {
    if (reqs.ticketIds.size <= TICKET_LOOKUP_LIMIT) {
      ticketsById = new Map();
      for (const id of reqs.ticketIds) {
        try {
          ticketsById.set(id, await getTicket(project, id));
        } catch (error) {
          if (!(error instanceof HacopaError && error.code === "not-found")) throw error;
        }
      }
    } else {
      const all = await listTickets(project);
      ticketsById = new Map(all.map((ticket) => [ticket.id, ticket]));
    }
  }

  const statuses = reqs.needsStatuses
    ? await (await import("../service/statuses.ts")).listStatuses(project)
    : undefined;
  const milestones = reqs.needsMilestones
    ? await (await import("../service/milestones.ts")).listMilestones(project)
    : undefined;
  const plans = reqs.needsPlans
    ? await (await import("../service/plans.ts")).listPlans(project)
    : undefined;

  return {
    ...(tickets === undefined ? {} : { tickets }),
    ...(ticketsById === undefined ? {} : { ticketsById }),
    ...(statuses === undefined ? {} : { statuses }),
    ...(milestones === undefined ? {} : { milestones }),
    ...(plans === undefined ? {} : { plans }),
  };
}

function writeExportFile(cwd: string, outputPath: string, markdown: string): string {
  const target = resolve(cwd, outputPath);
  const content = markdown === "" || markdown.endsWith("\n") ? markdown : `${markdown}\n`;
  try {
    writeFileSync(target, content, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    const reason = code === undefined ? undefined : OUTPUT_ERROR_MESSAGES[code];
    if (reason !== undefined) {
      throw new HacopaError("validation", reason, { rule: "output-path" });
    }
    throw error;
  }
  return target;
}

export async function pageExport(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const page = await getPage(project, await refId(project, "page", call.arg("ref")));
  const body = page.body ?? "";
  const data = await loadExportData(project, exportRequirements(body));
  const markdown = exportMarkdown(body, data);

  const outputPath = call.string("output");
  if (outputPath !== undefined) {
    const path = writeExportFile(call.cwd, outputPath, markdown);
    return {
      value: { id: page.id, name: page.name, folder: page.folder, path, markdown },
      text: `exported page ${page.name} to ${outputPath}`,
    };
  }
  return {
    value: { id: page.id, name: page.name, folder: page.folder, markdown },
    text: markdown,
  };
}

export async function ticketExport(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const id = await refId(project, "ticket", call.arg("ref"));
  const ticket = await getTicket(project, id);
  const comments = await listTicketComments(project, id);

  const merged = mergeExportRequirements(
    [
      ...(ticket.description === null ? [] : [exportRequirements(ticket.description)]),
      ...comments.map((comment) => exportRequirements(comment.body)),
    ],
    ticket.dependsOn,
  );
  // Avoid fetching the ticket a second time if it references itself.
  const ticketIds = new Set(merged.ticketIds);
  ticketIds.delete(ticket.id);
  const data = await loadExportData(project, { ...merged, ticketIds });
  const markdown = exportTicketMarkdown(ticket, comments, data);

  const outputPath = call.string("output");
  if (outputPath !== undefined) {
    const path = writeExportFile(call.cwd, outputPath, markdown);
    return {
      value: { id: ticket.id, title: ticket.title, path, markdown },
      text: `exported ticket #${ticket.id} to ${outputPath}`,
    };
  }
  return {
    value: { id: ticket.id, title: ticket.title, markdown },
    text: markdown,
  };
}
