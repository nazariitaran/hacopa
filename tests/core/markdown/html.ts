// Our tree as HTML in the spec's output format, to compare with the spec examples, commonmark.js
// and micromark.
import type { Block } from "../../../src/core/markdown/blocks.ts";
import type { Node } from "../../../src/core/markdown/inline.ts";
import { type DocumentOptions, parseDocument } from "../../../src/core/markdown/segments.ts";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ESCAPES[c] ?? c);

const SAFE = /[A-Za-z0-9\-_.!~*'();/?:@&=+$,#]/;

/** Percent-encodes a destination the way the reference renderers do, keeping %XX escapes. */
export function encodeHref(href: string): string {
  let out = "";
  for (let i = 0; i < href.length; i++) {
    const c = href[i] ?? "";
    if (c === "%" && /^[0-9a-fA-F]{2}$/.test(href.slice(i + 1, i + 3))) out += c;
    else if (SAFE.test(c)) out += c;
    else {
      const code = href.codePointAt(i) ?? 0;
      if (code > 0xffff) i++;
      if (code >= 0xd800 && code <= 0xdfff) out += "%EF%BF%BD";
      else out += encodeURIComponent(String.fromCodePoint(code));
    }
  }
  return out;
}

/** A link's destination; a wiki link's is its page name or `#` and the ticket id. */
function hrefOf(n: Node): string {
  if (n.page !== null) return n.page;
  if (n.ticket !== null) return `#${n.ticket}`;
  return n.href;
}

/** Alt text as the reference renderers print it: text escaped, raw HTML kept, breaks as \n. */
function altText(node: Node): string {
  let out = "";
  const walk = (first: Node | null): void => {
    for (let n = first; n; n = n.next) {
      if (n.type === "text" || n.type === "code") out += esc(n.text);
      else if (n.type === "html") out += n.text;
      else if (n.type === "softbreak" || n.type === "hardbreak") out += "\n";
      else walk(n.first);
    }
  };
  walk(node.first);
  return out;
}

export function inlineHtml(root: Node | null): string {
  let out = "";
  if (!root) return out;
  const walk = (first: Node | null): void => {
    for (let n = first; n; n = n.next) {
      switch (n.type) {
        case "text":
          out += esc(n.text);
          break;
        case "softbreak":
          out += "\n";
          break;
        case "hardbreak":
          out += "<br />\n";
          break;
        case "code":
          out += `<code>${esc(n.text)}</code>`;
          break;
        case "html":
          out += n.text;
          break;
        case "em":
        case "strong":
        case "del":
          out += `<${n.type}>`;
          walk(n.first);
          out += `</${n.type}>`;
          break;
        case "link":
          out += `<a href="${esc(encodeHref(hrefOf(n)))}"${n.title ? ` title="${esc(n.title)}"` : ""}>`;
          walk(n.first);
          out += "</a>";
          break;
        case "image": {
          const title = n.title ? ` title="${esc(n.title)}"` : "";
          out += `<img src="${esc(encodeHref(n.href))}" alt="${altText(n)}"${title} />`;
          break;
        }
        case "root":
          break;
      }
    }
  };
  walk(root.first);
  return out;
}

/**
 * The task box markup: cmark-gfm prints `<input type="checkbox" disabled="" />`, the GFM spec text
 * `<input disabled="" type="checkbox">`, and micromark puts `checked` last.
 */
export type TaskStyle = "cmark-gfm" | "spec" | "micromark";

function taskBox(checked: boolean, style: TaskStyle): string {
  const on = checked ? 'checked="" ' : "";
  if (style === "spec") return `<input ${on}disabled="" type="checkbox"> `;
  if (style === "micromark") {
    return `<input type="checkbox" disabled=""${checked ? ' checked=""' : ""} /> `;
  }
  return `<input type="checkbox" ${on}disabled="" /> `;
}

export function blocksHtml(root: Block, taskStyle: TaskStyle = "cmark-gfm"): string {
  let out = "";
  // A task box waiting for the item's first paragraph; a loose item puts it inside the <p>.
  let box = "";
  const cr = () => {
    if (out.length > 0 && !out.endsWith("\n")) out += "\n";
  };
  const render = (b: Block, tight: boolean): void => {
    switch (b.kind) {
      case "document":
      case "directive":
        for (const c of b.children) render(c, false);
        break;
      case "leaf":
      case "defs":
        break;
      case "paragraph":
        if (tight) out += box + inlineHtml(b.inline);
        else {
          cr();
          out += `<p>${box}${inlineHtml(b.inline)}</p>`;
          cr();
        }
        box = "";
        break;
      case "heading":
        cr();
        out += `<h${b.level}>${inlineHtml(b.inline)}</h${b.level}>`;
        cr();
        break;
      case "hr":
        cr();
        out += "<hr />";
        cr();
        break;
      case "code": {
        cr();
        const lang = b.fenced ? (b.info.split(/[ \t]+/)[0] ?? "") : "";
        const body = b.strings.length > 0 ? `${b.strings.join("\n")}\n` : "";
        out += `<pre><code${lang ? ` class="language-${esc(lang)}"` : ""}>${esc(body)}</code></pre>`;
        cr();
        break;
      }
      case "html":
        cr();
        out += b.strings.map((line) => `${line}\n`).join("");
        break;
      case "quote":
        cr();
        out += "<blockquote>";
        cr();
        for (const c of b.children) render(c, false);
        cr();
        out += "</blockquote>";
        cr();
        break;
      case "list": {
        cr();
        const tag = b.ordered ? "ol" : "ul";
        out += b.ordered && b.start !== 1 ? `<ol start="${b.start}">` : `<${tag}>`;
        cr();
        for (const item of b.children) render(item, b.tight);
        cr();
        out += `</${tag}>`;
        cr();
        break;
      }
      case "item":
        out += "<li>";
        if (b.checked !== undefined) {
          box = taskBox(b.checked, taskStyle);
          if (b.children.find((c) => c.kind !== "defs")?.kind !== "paragraph") {
            out += box;
            box = "";
          }
        }
        for (const c of b.children) render(c, tight);
        out += "</li>";
        cr();
        break;
      case "table": {
        cr();
        const [header = [], ...rows] = b.cellInlines ?? [];
        const align = (i: number) => (b.align[i] ? ` align="${b.align[i]}"` : "");
        out += "<table>\n<thead>\n<tr>\n";
        for (const [i, cell] of header.entries())
          out += `<th${align(i)}>${inlineHtml(cell)}</th>\n`;
        out += "</tr>\n</thead>\n";
        if (rows.length > 0) {
          out += "<tbody>\n";
          for (const row of rows) {
            out += "<tr>\n";
            for (const [i, cell] of row.entries()) {
              out += `<td${align(i)}>${inlineHtml(cell)}</td>\n`;
            }
            out += "</tr>\n";
          }
          out += "</tbody>\n";
        }
        out += "</table>";
        cr();
        break;
      }
    }
  };
  render(root, false);
  return out;
}

export function toHtml(
  source: string,
  options: DocumentOptions = {},
  taskStyle: TaskStyle = "cmark-gfm",
): string {
  return blocksHtml(parseDocument(source, options).root, taskStyle);
}
