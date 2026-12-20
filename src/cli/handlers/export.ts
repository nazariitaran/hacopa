import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { HacopaError } from "../../core/errors.ts";
import { exportMarkdown, exportTicketMarkdown } from "../../core/markdown/export/export.ts";
import {
  exportRequirements,
  mergeExportRequirements,
} from "../../core/markdown/export/requirements.ts";
import { listTicketComments } from "../../service/comments.ts";
import { getPage } from "../../service/pages.ts";
import { loadReferences } from "../../service/references.ts";
import { getTicket } from "../../service/tickets.ts";
import { usageError } from "../args.ts";
import { refId } from "../refs.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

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

export function checkExportOutput(line: CallLine): void {
  const output = line.string("output");
  if (output !== undefined && (output.trim() === "" || output.includes("\0"))) {
    throw usageError("--output takes a valid file path", line.commandPath, { flag: "--output" });
  }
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
  const data = await loadReferences(project, exportRequirements(body));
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
  const data = await loadReferences(project, { ...merged, ticketIds });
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
