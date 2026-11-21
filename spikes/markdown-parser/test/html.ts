/** Test-only: our tree -> HTML in the spec's output format, to compare with the spec examples and commonmark.js. */
import type { Block } from "../src/blocks"
import type { Node } from "../src/inline"
import { parseDocument, type DocumentOptions } from "../src/segments"

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"))

const SAFE = /[A-Za-z0-9\-_.!~*'();/?:@&=+$,#]/
/** Percent-encode a destination the way the reference renderers do, keeping existing %XX escapes. */
export function encodeHref(href: string): string {
  let out = ""
  for (let i = 0; i < href.length; i++) {
    const c = href[i]!
    if (c === "%" && /^[0-9a-fA-F]{2}$/.test(href.slice(i + 1, i + 3))) out += c
    else if (SAFE.test(c)) out += c
    else {
      const code = href.codePointAt(i)!
      const ch = String.fromCodePoint(code)
      if (code > 0xffff) i++
      if (code >= 0xd800 && code <= 0xdfff) out += "%EF%BF%BD"
      else out += encodeURIComponent(ch)
    }
  }
  return out
}

/** alt text as the reference renderers print it: text escaped, raw HTML as written, breaks as newlines */
function altText(node: Node): string {
  let out = ""
  const walk = (n: Node | null): void => {
    for (; n; n = n.next) {
      if (n.type === "text" || n.type === "code") out += esc(n.text)
      else if (n.type === "html") out += n.text
      else if (n.type === "softbreak" || n.type === "hardbreak") out += "\n"
      else walk(n.first)
    }
  }
  walk(node.first)
  return out
}

export function inlineHtml(root: Node | null): string {
  let out = ""
  if (!root) return out
  const walk = (n: Node | null): void => {
    for (; n; n = n.next) {
      switch (n.type) {
        case "text":
          out += esc(n.text)
          break
        case "softbreak":
          out += "\n"
          break
        case "hardbreak":
          out += "<br />\n"
          break
        case "code":
          out += `<code>${esc(n.text)}</code>`
          break
        case "html":
          out += n.text
          break
        case "em":
        case "strong":
        case "del":
          out += `<${n.type}>`
          walk(n.first)
          out += `</${n.type}>`
          break
        case "link":
          out += `<a href="${esc(encodeHref(n.href))}"${n.title ? ` title="${esc(n.title)}"` : ""}>`
          walk(n.first)
          out += "</a>"
          break
        case "image":
          out += `<img src="${esc(encodeHref(n.href))}" alt="${altText(n)}"${n.title ? ` title="${esc(n.title)}"` : ""} />`
          break
      }
    }
  }
  walk(root.first)
  return out
}

export interface HtmlOptions {
  /** task box markup: cmark-gfm prints `<input type="checkbox" disabled="" />`, the GFM spec text `<input disabled="" type="checkbox">` */
  taskStyle?: "cmark-gfm" | "spec" | "micromark"
}

export function blocksHtml(root: Block, options: HtmlOptions = {}): string {
  let out = ""
  /** a task box waiting for the item's first paragraph (loose items put it inside the <p>) */
  let box = ""
  const cr = () => {
    if (out.length > 0 && !out.endsWith("\n")) out += "\n"
  }
  const render = (b: Block, tight: boolean): void => {
    switch (b.kind) {
      case "document":
      case "directive":
        for (const c of b.children) render(c, false)
        break
      case "leaf":
        break
      case "paragraph":
        if (tight) out += box + inlineHtml(b.inline as Node)
        else {
          cr()
          out += `<p>${box}${inlineHtml(b.inline as Node)}</p>`
          cr()
        }
        box = ""
        break
      case "heading":
        cr()
        out += `<h${b.level}>${inlineHtml(b.inline as Node)}</h${b.level}>`
        cr()
        break
      case "hr":
        cr()
        out += "<hr />"
        cr()
        break
      case "code": {
        cr()
        const lang = b.fenced ? b.info.split(/[ \t]+/)[0]! : ""
        const body = b.strings.length > 0 ? b.strings.join("\n") + "\n" : ""
        out += `<pre><code${lang ? ` class="language-${esc(lang)}"` : ""}>${esc(body)}</code></pre>`
        cr()
        break
      }
      case "html":
        cr()
        out += b.strings.map((line) => line + "\n").join("")
        break
      case "quote":
        cr()
        out += "<blockquote>"
        cr()
        for (const c of b.children) render(c, false)
        cr()
        out += "</blockquote>"
        cr()
        break
      case "list": {
        cr()
        const tag = b.ordered ? "ol" : "ul"
        out += b.ordered && b.start !== 1 ? `<ol start="${b.start}">` : `<${tag}>`
        cr()
        for (const item of b.children) render(item, b.tight)
        cr()
        out += `</${tag}>`
        cr()
        break
      }
      case "item":
        out += "<li>"
        if (b.checked !== undefined) {
          const style = options.taskStyle ?? "cmark-gfm"
          box =
            style === "spec"
              ? `<input ${b.checked ? 'checked="" ' : ""}disabled="" type="checkbox"> `
              : style === "micromark"
              ? `<input type="checkbox" disabled=""${b.checked ? ' checked=""' : ""} /> `
              : `<input type="checkbox" ${b.checked ? 'checked="" ' : ""}disabled="" /> `
          if (b.children.find((c) => c.kind !== "defs")?.kind !== "paragraph") {
            out += box
            box = ""
          }
        }
        for (const c of b.children) render(c, tight)
        out += "</li>"
        cr()
        break
      case "table": {
        cr()
        const cells = b.cellInlines as Node[][]
        const align = (i: number) => (b.align[i] ? ` align="${b.align[i]}"` : "")
        out += "<table>\n<thead>\n<tr>\n"
        cells[0]!.forEach((cell, i) => (out += `<th${align(i)}>${inlineHtml(cell)}</th>\n`))
        out += "</tr>\n</thead>\n"
        if (cells.length > 1) {
          out += "<tbody>\n"
          for (const row of cells.slice(1)) {
            out += "<tr>\n"
            row.forEach((cell, i) => (out += `<td${align(i)}>${inlineHtml(cell)}</td>\n`))
            out += "</tr>\n"
          }
          out += "</tbody>\n"
        }
        out += "</table>"
        cr()
        break
      }
    }
  }
  render(root, false)
  return out
}

export function toHtml(source: string, options: DocumentOptions = {}, html: HtmlOptions = {}): string {
  return blocksHtml(parseDocument(source, options).root, html)
}
