import { SEARCH_DEFAULTS, SEARCH_KINDS, type SearchHit, type SearchKind } from "../core/search.ts";
import type { SearchScope } from "../core/search-rows.ts";
import {
  type ProjectSearchOptions,
  type ProjectSearchResult,
  type SearchMeta,
  searchProject,
} from "../service/search.ts";
import { usageError } from "./args.ts";
import { parsedId } from "./refs.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

const PATH = ["search"];
const SCOPES: readonly SearchScope[] = ["tickets", "pages", "comments"];
const OFFSET = /^(?:0|[1-9][0-9]*)$/;

function isScope(value: string): value is SearchScope {
  return (SCOPES as readonly string[]).includes(value);
}

function countFlag(line: CallLine, name: string, least: 0 | 1): number | undefined {
  const value = line.string(name);
  if (value === undefined) return undefined;
  const count = least === 1 ? parsedId(value) : OFFSET.test(value) ? Number(value) : undefined;
  if (count === undefined || !Number.isSafeInteger(count)) {
    throw usageError(`--${name} takes a whole number, at least ${least}`, PATH, {
      flag: `--${name}`,
    });
  }
  return count;
}

function clash(first: string, second: string): never {
  throw usageError(`${first} and ${second} cannot be given together`, PATH, {
    flags: [first, second],
  });
}

/** The flags as search options; a malformed number, scope or mix of filters is `usage`. */
export function searchOptions(line: CallLine): ProjectSearchOptions {
  const scope = line.string("in");
  if (scope !== undefined && !isScope(scope)) {
    throw usageError(`--in takes one of ${SCOPES.join(", ")}`, PATH, { flag: "--in" });
  }
  const folder = line.string("folder");
  const status = line.string("status");
  if (folder !== undefined && status !== undefined) clash("--folder", "--status");
  if (scope === "tickets" && folder !== undefined) clash("--in tickets", "--folder");
  if (scope === "pages" && status !== undefined) clash("--in pages", "--status");
  const perItem = countFlag(line, "per-item", 1);
  const limit = countFlag(line, "limit", 1);
  const offset = countFlag(line, "offset", 0);
  return {
    ...(scope === undefined ? {} : { scope }),
    ...(folder === undefined ? {} : { folder }),
    ...(status === undefined ? {} : { status }),
    ...(line.boolean("include-archived") ? { includeArchived: true } : {}),
    ...(perItem === undefined ? {} : { perItem }),
    ...(limit === undefined ? {} : { limit }),
    ...(offset === undefined ? {} : { offset }),
    ...(line.boolean("paragraph") ? { paragraphs: true } : {}),
  };
}

interface MatchOut {
  line: number | null;
  from?: number;
  to?: number;
  trail?: string[];
  text: string;
}

/** With paragraphs, the hits in one paragraph of an item share one match. */
function matchesOf(hits: readonly SearchHit[]): MatchOut[] {
  const out: MatchOut[] = [];
  for (const hit of hits) {
    const trail = hit.headings.length === 0 ? {} : { trail: [...hit.headings] };
    const paragraph = hit.paragraph;
    if (paragraph === undefined) {
      out.push({ line: hit.line, ...trail, text: hit.text });
      continue;
    }
    const last = out[out.length - 1];
    if (last?.from === paragraph.from) continue;
    out.push({
      line: hit.line,
      from: paragraph.from,
      to: paragraph.to,
      ...trail,
      text: paragraph.text,
    });
  }
  return out;
}

function placeOf(meta: SearchMeta): object {
  switch (meta.kind) {
    case "ticket":
      return { status: meta.status };
    case "page":
      return { folder: meta.folder, ...(meta.archived ? { archived: true } : {}) };
    case "ticket-comment":
      return { ticket: meta.ticketId, ticketTitle: meta.ticketTitle, status: meta.status };
    case "page-comment":
      return {
        thread: meta.threadId,
        page: meta.pageId,
        pagePath: meta.pagePath,
        resolved: meta.resolved,
        ...(meta.archived ? { archived: true } : {}),
      };
  }
}

/** What the item line names beside the kind and id. */
function placeText(meta: SearchMeta, title: string | undefined): string {
  switch (meta.kind) {
    case "ticket":
      return `${title ?? ""}  [${meta.status}]`;
    case "page":
      return `${title ?? ""}${meta.archived ? "  archived" : ""}`;
    case "ticket-comment":
      return `on #${meta.ticketId} ${meta.ticketTitle}  [${meta.status}]`;
    case "page-comment":
      return `on ${meta.pagePath}, thread ${meta.threadId}${meta.resolved ? ", resolved" : ""}${meta.archived ? ", archived" : ""}`;
  }
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function hitsText(shown: number, all: number): string {
  return shown === all ? plural(all, "hit") : `${shown} of ${all} hits`;
}

function cutOf(
  result: ProjectSearchResult,
): Partial<Record<SearchKind, { items: number; hits: number }>> {
  const cut: Partial<Record<SearchKind, { items: number; hits: number }>> = {};
  for (const kind of SEARCH_KINDS) {
    const count = result.byKind[kind];
    const items = count.items - count.shownItems;
    const hits = count.hits - count.shownHits;
    if (items > 0 || hits > 0) cut[kind] = { items, hits };
  }
  return cut;
}

function matchText(match: MatchOut): string[] {
  const trail = match.trail === undefined ? "" : `${match.trail.join(" > ")}: `;
  if (match.line === null) return [`  title  ${match.text}`];
  if (match.from === undefined || match.to === undefined) {
    return [`  ${match.line}  ${trail}${match.text}`];
  }
  const lines = match.from === match.to ? `${match.from}` : `${match.from}-${match.to}`;
  const head = match.trail === undefined ? `  ${lines}` : `  ${lines}  ${match.trail.join(" > ")}`;
  return [head, ...match.text.split("\n").map((text) => `    ${text}`)];
}

function perItemOf(options: ProjectSearchOptions): number {
  return options.perItem ?? SEARCH_DEFAULTS.perItem;
}

/** How to read on: the offset of the next hits, and the per-item cap that shows every hit. */
function nextOf(result: ProjectSearchResult): { offset?: number; perItem?: number } | undefined {
  if (result.next === null && result.pastPerItem === 0) return undefined;
  return {
    ...(result.next === null ? {} : { offset: result.next }),
    ...(result.pastPerItem === 0 ? {} : { perItem: result.mostHits }),
  };
}

const READ_MORE =
  "read more: page show <id> --lines a-b, ticket show <id> --lines a-b, page-comment show <thread>, ticket comment list <ticket>";

export async function search(call: Call): Promise<CommandOutput> {
  const query = call.arg("query");
  const options = searchOptions(call);
  const result = await searchProject(call.resolvedProject(), query, options);
  const results = result.matches.map((match) => ({
    kind: match.kind,
    id: match.id,
    ...(match.title === undefined ? {} : { title: match.title }),
    ...placeOf(match.meta),
    hits: match.hitCount,
    matches: matchesOf(match.hits),
  }));
  const cut = cutOf(result);
  const next = nextOf(result);
  const value = {
    query,
    terms: result.terms.map((term, index) => ({ term, items: result.termItems[index] ?? 0 })),
    total: { items: result.items, hits: result.hits },
    shown: { items: results.length, hits: result.shownHits, offset: result.offset },
    ...(Object.keys(cut).length === 0 ? {} : { cut }),
    ...(next === undefined ? {} : { next }),
    results,
  };

  if (result.items === 0) return { value, text: `no matches for ${query}` };
  const lines: string[] = [];
  result.matches.forEach((match, index) => {
    const head = `${match.kind} ${match.id}  ${placeText(match.meta, match.title)}`;
    lines.push(`${head}  ${hitsText(match.hits.length, match.hitCount)}`);
    for (const out of results[index]?.matches ?? []) lines.push(...matchText(out));
    lines.push("");
  });
  const totals = `${plural(result.items, "item")}, ${plural(result.hits, "hit")}`;
  lines.push(
    Object.keys(cut).length === 0
      ? totals
      : `${totals}; shown ${plural(results.length, "item")}, ${plural(result.shownHits, "hit")}`,
  );
  const left = SEARCH_KINDS.flatMap((kind) => {
    const count = cut[kind];
    return count === undefined
      ? []
      : [`${kind}: ${plural(count.items, "item")}, ${plural(count.hits, "hit")}`];
  });
  if (left.length > 0) lines.push(`left out: ${left.join("; ")}`);
  if (result.next !== null) lines.push(`--offset ${result.next} for more`);
  if (result.pastPerItem > 0) {
    lines.push(
      `--per-item ${result.mostHits} for the ${plural(result.pastPerItem, "hit")} past ${perItemOf(options)} per item`,
    );
  }
  lines.push(READ_MORE);
  return { value, text: lines.join("\n") };
}
