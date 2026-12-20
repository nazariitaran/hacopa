import { checkPageName, type PageSummary } from "../../core/entities/page.ts";
import { sliceLines } from "../../core/line-range.ts";
import {
  createPage,
  deletePage,
  getPage,
  listPages,
  movePage,
  renamePage,
  setPageArchived,
  writePageBody,
} from "../../service/pages.ts";
import { linesFlag, sliceText } from "../lines.ts";
import { columns } from "../output.ts";
import { idArg, refId } from "../refs.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

function where(folder: string | null): string {
  return folder === null ? "at the top level" : `in ${folder}`;
}

function pageListText(pages: readonly PageSummary[]): string {
  if (pages.length === 0) return "no pages";
  return columns(
    pages.map((p) => [
      p.id,
      p.folder ?? "-",
      p.name,
      `${p.updated}${p.archived ? "  archived" : ""}`,
    ]),
  );
}

export function checkPageId(line: CallLine): void {
  idArg(line, "page");
}

export function checkNewPageName(line: CallLine, arg: string): void {
  checkPageName(line.arg(arg));
}

export async function pageList(call: Call): Promise<CommandOutput> {
  const pages = await listPages(call.resolvedProject(), {
    folder: call.string("folder"),
    includeArchived: call.boolean("include-archived"),
  });
  return { value: pages, text: pageListText(pages) };
}

function withThreads(openThreads: number, text: string): string {
  if (openThreads === 0) return text;
  const head = `threads   ${openThreads} open`;
  return text === "" ? head : `${head}\n\n${text}`;
}

export async function pageShow(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const page = await getPage(project, await refId(project, "page", call.arg("ref")));
  const { countOpenThreadsOnPage } = await import("../../service/comments.ts");
  const openThreads = await countOpenThreadsOnPage(project, page.id);
  const range = linesFlag(call);
  if (range === undefined) {
    return { value: { ...page, openThreads }, text: withThreads(openThreads, page.body ?? "") };
  }
  const slice = sliceLines(page.body, range, "body");
  const { from, to, total } = slice;
  return {
    value: { ...page, body: slice.text, openThreads, lines: { from, to, total } },
    text: withThreads(openThreads, sliceText(slice)),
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
    idArg(call, "page"),
    call.string("body") ?? null,
    call.string("if-match"),
  );
  return { value: page, text: `wrote the body of page ${page.name}` };
}

export async function pageRename(call: Call): Promise<CommandOutput> {
  const page = await renamePage(call.resolvedProject(), idArg(call, "page"), call.arg("new name"));
  return { value: page, text: `renamed the page to ${page.name}` };
}

export async function pageMove(call: Call): Promise<CommandOutput> {
  const page = await movePage(
    call.resolvedProject(),
    idArg(call, "page"),
    call.string("folder") ?? "",
  );
  const to = page.folder === null ? "to the top level" : `to ${page.folder}`;
  return { value: page, text: `moved page ${page.name} ${to}` };
}

export async function pageArchive(call: Call): Promise<CommandOutput> {
  const page = await setPageArchived(call.resolvedProject(), idArg(call, "page"), true);
  return { value: page, text: `archived page ${page.name}` };
}

export async function pageUnarchive(call: Call): Promise<CommandOutput> {
  const page = await setPageArchived(call.resolvedProject(), idArg(call, "page"), false);
  return { value: page, text: `unarchived page ${page.name}` };
}

export async function pageDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deletePage(call.resolvedProject(), idArg(call, "page"));
  return { value: deletion, text: `deleted page ${deletion.deleted.name}` };
}
