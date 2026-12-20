import { checkPageName, type PageSummary } from "../core/entities/page.ts";
import { sliceLines } from "../core/line-range.ts";
import {
  createPage,
  deletePage,
  getPage,
  listPages,
  movePage,
  renamePage,
  setPageArchived,
  writePageBody,
} from "../service/pages.ts";
import { linesFlag, sliceText } from "./lines.ts";
import { idArg, refId } from "./refs.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

function where(folder: string | null): string {
  return folder === null ? "at the top level" : `in ${folder}`;
}

/**
 * One line per page in tree order: its id, its folder's path, its name, when it last changed and,
 * for an archived page, `archived`.
 */
export function pageListText(pages: readonly PageSummary[]): string {
  if (pages.length === 0) return "no pages";
  const idWidth = Math.max(...pages.map((p) => String(p.id).length));
  const folders = pages.map((p) => p.folder ?? "-");
  const folderWidth = Math.max(...folders.map((f) => f.length));
  const nameWidth = Math.max(...pages.map((p) => p.name.length));
  return pages
    .map(
      (p, n) =>
        `${String(p.id).padStart(idWidth)}  ${folders[n]?.padEnd(folderWidth)}  ${p.name.padEnd(nameWidth)}  ${p.updated}${p.archived ? "  archived" : ""}`,
    )
    .join("\n");
}

export function checkPageId(line: CallLine, command: string): void {
  idArg(line, command, "page");
}

/** A name that breaks the rules fails before the project opens or stdin is read. */
export function checkNewPageName(line: CallLine, arg: string): void {
  checkPageName(line.arg(arg));
}

export async function pageList(call: Call): Promise<CommandOutput> {
  const pages = await listPages(
    call.resolvedProject(),
    call.string("folder"),
    call.boolean("include-archived"),
  );
  return { value: pages, text: pageListText(pages) };
}

export async function pageShow(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const page = await getPage(project, await refId(project, "page", call.arg("ref")));
  const range = linesFlag(call, "page show");
  if (range === undefined) return { value: page, text: page.body ?? "" };
  const slice = sliceLines(page.body, range, "body");
  const { from, to, total } = slice;
  return {
    value: { ...page, body: slice.text, lines: { from, to, total } },
    text: sliceText(slice),
  };
}

export async function pageCreate(call: Call): Promise<CommandOutput> {
  const folder = call.string("folder");
  const page = await createPage(call.resolvedProject(), {
    name: call.arg("name"),
    body: call.string("body") ?? null,
    ...(folder === undefined ? {} : { folder }),
  });
  return { value: page, text: `created page ${page.id}: ${page.name} ${where(page.folder)}` };
}

export async function pageUpdate(call: Call): Promise<CommandOutput> {
  const page = await writePageBody(
    call.resolvedProject(),
    idArg(call, "page update", "page"),
    call.string("body") ?? null,
    call.string("if-match"),
  );
  return { value: page, text: `wrote the body of page ${page.name}` };
}

export async function pageRename(call: Call): Promise<CommandOutput> {
  const page = await renamePage(
    call.resolvedProject(),
    idArg(call, "page rename", "page"),
    call.arg("new name"),
  );
  return { value: page, text: `renamed the page to ${page.name}` };
}

export async function pageMove(call: Call): Promise<CommandOutput> {
  const page = await movePage(
    call.resolvedProject(),
    idArg(call, "page move", "page"),
    call.string("folder") ?? "",
  );
  const to = page.folder === null ? "to the top level" : `to ${page.folder}`;
  return { value: page, text: `moved page ${page.name} ${to}` };
}

export async function pageArchive(call: Call): Promise<CommandOutput> {
  const page = await setPageArchived(
    call.resolvedProject(),
    idArg(call, "page archive", "page"),
    true,
  );
  return { value: page, text: `archived page ${page.name}` };
}

export async function pageUnarchive(call: Call): Promise<CommandOutput> {
  const page = await setPageArchived(
    call.resolvedProject(),
    idArg(call, "page unarchive", "page"),
    false,
  );
  return { value: page, text: `unarchived page ${page.name}` };
}

export async function pageDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deletePage(call.resolvedProject(), idArg(call, "page delete", "page"));
  return { value: deletion, text: `deleted page ${deletion.deleted.name}` };
}
