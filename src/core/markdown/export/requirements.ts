import { type Block, parseBlocks } from "../blocks.ts";
import { PAGE_BLOCKS, parseHeader } from "../segments.ts";
import { prepareSource } from "./source.ts";
import { rewriteTableRow, rewriteWikiLinks } from "./wiki-links.ts";

/** What project datasets a document needs before rendering, so callers load only what is used. */
export interface ExportRequirements {
  readonly needsTickets: boolean;
  readonly needsStatuses: boolean;
  readonly needsMilestones: boolean;
  readonly needsPlans: boolean;
  /** Ticket ids referenced by bare `[[#id]]` wiki links (whose titles are resolved). */
  readonly ticketIds: ReadonlySet<number>;
}

function collectBlockRequirements(
  blocks: readonly Block[],
  lines: readonly string[],
  out: {
    needsTickets: boolean;
    needsStatuses: boolean;
    needsMilestones: boolean;
    needsPlans: boolean;
    ticketIds: Set<number>;
  },
): void {
  const stack = [...blocks].reverse();
  for (let b = stack.pop(); b !== undefined; b = stack.pop()) {
    switch (b.kind) {
      case "leaf": {
        const { attrs } = parseHeader(b.rest);
        if (b.name === "ticket-list" || b.name === "progress") {
          out.needsTickets = true;
        } else if (b.name === "ticket-table") {
          out.needsTickets = true;
          if (attrs.sort === "status") out.needsStatuses = true;
          if (attrs.sort === "milestone") out.needsMilestones = true;
        } else if (b.name === "plan") {
          out.needsPlans = true;
          out.needsTickets = true;
        }
        break;
      }
      case "paragraph":
      case "heading": {
        const slice = lines.slice(b.line, b.endLine + 1).join("\n");
        if (slice.includes("[[")) {
          rewriteWikiLinks(slice, (wiki) => {
            if (wiki.ticket !== null && !wiki.label) out.ticketIds.add(wiki.ticket);
            return "";
          });
        }
        break;
      }
      case "table": {
        const rowIndices = [b.line, ...b.rowLines];
        for (const ln of rowIndices) {
          const line = lines[ln] ?? "";
          if (line.includes("[[")) {
            rewriteTableRow(line, (wiki) => {
              if (wiki.ticket !== null && !wiki.label) out.ticketIds.add(wiki.ticket);
              return "";
            });
          }
        }
        break;
      }
      case "directive":
      case "quote":
      case "list":
      case "item":
        for (let i = b.children.length - 1; i >= 0; i--) {
          const child = b.children[i];
          if (child !== undefined) stack.push(child);
        }
        break;
    }
  }
}

export function exportRequirements(source: string): ExportRequirements {
  const out = {
    needsTickets: false,
    needsStatuses: false,
    needsMilestones: false,
    needsPlans: false,
    ticketIds: new Set<number>(),
  };
  if (!source.includes("::") && !source.includes("[[")) return out;
  const { lines, parseSource } = prepareSource(source);
  const parsed = parseBlocks(parseSource, {
    gfm: true,
    emptyTasks: true,
    directives: PAGE_BLOCKS,
  });
  collectBlockRequirements(parsed.root.children, lines, out);
  return out;
}

export function mergeExportRequirements(
  list: readonly ExportRequirements[],
  extraTicketIds: readonly number[] = [],
): ExportRequirements {
  let needsTickets = false;
  let needsStatuses = false;
  let needsMilestones = false;
  let needsPlans = false;
  const ticketIds = new Set<number>(extraTicketIds);
  for (const item of list) {
    if (item.needsTickets) needsTickets = true;
    if (item.needsStatuses) needsStatuses = true;
    if (item.needsMilestones) needsMilestones = true;
    if (item.needsPlans) needsPlans = true;
    for (const id of item.ticketIds) ticketIds.add(id);
  }
  return { needsTickets, needsStatuses, needsMilestones, needsPlans, ticketIds };
}
