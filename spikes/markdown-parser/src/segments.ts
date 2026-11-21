/**
 * Page source (markdown + `:::` directives) -> the segment model the reader, comments and page checker use.
 *   1. front matter is blanked out (its lines stay, so lines stay page lines)
 *   2. parseDocument(): blocks, directives and inlines in one parse
 *   3. the tree -> flat blocks with inline tokens; escape sequences are stripped here, as a separate step
 */
import { Block, MAX_NESTING, parseBlocks, type BlockOptions, type Issue, type RefDef } from "./blocks"
import { InlineParser, Node, type InlineOptions } from "./inline"

export { MAX_NESTING } from "./blocks"
export const MAX_DEPTH = MAX_NESTING

// ---------------------------------------------------------------------------------------------
// Types

export interface Inline {
  text: string
  bold?: true
  italic?: true
  strike?: true
  code?: true
  href?: string
  title?: string
  /** An image: `text` is its alt text, this is its src. */
  image?: string
}

interface BlockBase {
  quote: number
  depth: number
  /** 0-based page line where the block starts. */
  line?: number
}

export interface TextBlock extends BlockBase {
  kind: "heading" | "paragraph" | "item"
  text: string
  tokens: Inline[]
  level?: number
  ordered?: boolean
  number?: number
  checked?: boolean
  taskLine?: number
}

export interface CodeBlock extends BlockBase {
  kind: "code"
  lang: string
  info: string
  fenced: boolean
  lines: string[]
}

export interface Cell {
  text: string
  tokens: Inline[]
}

export interface TableBlock extends BlockBase {
  kind: "table"
  align: ("left" | "center" | "right" | undefined)[]
  header: Cell[]
  rows: Cell[][]
  rowLines?: number[]
}

export interface HtmlBlock extends BlockBase {
  kind: "html"
  lines: string[]
}

export interface RuleBlock extends BlockBase {
  kind: "hr"
}

export type PageBlock = TextBlock | CodeBlock | TableBlock | HtmlBlock | RuleBlock
export type { PageBlock as Block }

export interface MarkdownNode {
  kind: "markdown"
  id: string
  line: number
  endLine: number
  blocks: PageBlock[]
}

export interface ContainerNode {
  kind: "container"
  id: string
  line: number
  type: string
  title: string
  attrs: Record<string, string>
  children: PageNode[]
}

export interface WidgetNode {
  kind: "widget"
  id: string
  line: number
  type: string
  title: string
  attrs: Record<string, string>
}

export type PageNode = MarkdownNode | ContainerNode | WidgetNode

export interface Problem {
  line: number
  message: string
}

export interface Page {
  nodes: PageNode[]
  problems: Problem[]
  frontMatterLines: number
}

export interface ParseOptions {
  markdown?: { wikiLinks?: boolean }
  locate?: boolean
}

// ---------------------------------------------------------------------------------------------
// The parser entry: blocks, then inlines over every paragraph, heading and cell

export interface DocumentOptions extends BlockOptions, InlineOptions {}

export interface Document {
  root: Block
  refs: Map<string, RefDef>
  issues: Issue[]
}

export function parseDocument(source: string, options: DocumentOptions = {}): Document {
  const parsed = parseBlocks(source, options)
  const inline = new InlineParser(parsed.refs, options)
  const stack: Block[] = [parsed.root]
  while (stack.length > 0) {
    const b = stack.pop()!
    if (b.kind === "paragraph" || b.kind === "heading") b.inline = inline.parse(b.content)
    else if (b.kind === "table") b.cellInlines = b.rows.map((row) => row.map((cell) => inline.parse(cell)))
    for (let i = b.children.length - 1; i >= 0; i--) stack.push(b.children[i]!)
  }
  return parsed
}

// ---------------------------------------------------------------------------------------------
// Escape sequences and control characters: a separate step on everything we hand out

const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u009b[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\u001b[@-Z\\-_]/g
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g
const DIRTY = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/

export const clean = (value: string): string => (DIRTY.test(value) ? value.replace(ANSI, "").replace(CONTROL, "") : value)

// ---------------------------------------------------------------------------------------------
// Directives

export const CONTAINER_TYPES = ["tabs", "tab", "details", "callout", "columns", "column"]
export const WIDGET_TYPES = ["items", "progress", "meter", "table", "plan", "image"]
const DIRECTIVES = { containers: CONTAINER_TYPES, leaves: WIDGET_TYPES }
const ATTR = /(^|\s)([A-Za-z][\w-]*)=("([^"]*)"|\S+)/g
const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/

export function parseHeader(rest: string): { title: string; attrs: Record<string, string> } {
  const attrs: Record<string, string> = {}
  const title = clean(rest)
    .replace(ATTR, (_all, lead: string, key: string, raw: string, quoted: string | undefined) => {
      attrs[key] = quoted ?? raw
      return lead
    })
    .replace(/\s+/g, " ")
    .trim()
  return { title, attrs }
}

function message(issue: Issue): string {
  switch (issue.kind) {
    case "unknown-leaf":
      return `unknown widget "${issue.name}"`
    case "unknown-container":
      return `unknown block "${issue.name}"`
    case "stray-close":
      return "':::' closes nothing"
    case "unclosed-directive":
      return `"${issue.name}" is never closed with ':::'`
    case "unclosed-fence":
      return "a code fence is never closed"
    case "unclosed-html":
      return "an HTML comment or raw HTML block is never closed: the rest of the page is shown as HTML"
    case "too-deep":
      return `"${issue.name}" is nested too deep and is shown as text`
    case "too-deep-nesting":
      return `nesting deeper than ${MAX_NESTING} levels is shown as plain text`
  }
}

// ---------------------------------------------------------------------------------------------
// Inline tree -> flat tokens

type Style = Omit<Inline, "text">

const sameStyle = (a: Inline, b: Style): boolean =>
  a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.code === b.code && a.href === b.href && a.title === b.title && a.image === b.image

const isGap = (c: number): boolean => c === 32 || c === 9 || c === 10

/** Plain text of a subtree (image alt text). Iterative. */
export function plainText(node: Node): string {
  let out = ""
  const stack: (Node | null)[] = [node.first]
  while (stack.length > 0) {
    let n = stack.pop()!
    while (n) {
      if (n.type === "text" || n.type === "code" || n.type === "html") out += n.text
      else if (n.type === "softbreak") out += " "
      else if (n.type === "hardbreak") out += "\n"
      if (n.first) {
        stack.push(n.next)
        n = n.first
        continue
      }
      n = n.next
    }
  }
  return out
}

/** Inline tree -> tokens, each with the styles of every node around it. Iterative, so deep nesting is fine. */
export function inlineTokens(root: Node | null): Inline[] {
  const tokens: Inline[] = []
  if (!root) return tokens
  const push = (value: string, style: Style): void => {
    if (value.length === 0) return
    const last = tokens[tokens.length - 1]
    if (last && sameStyle(last, style)) last.text += value
    else tokens.push({ text: value, ...style })
  }
  const stack: { node: Node | null; style: Style }[] = [{ node: root.first, style: {} }]
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!
    const n = frame.node
    if (!n) {
      stack.pop()
      continue
    }
    frame.node = n.next
    const style = frame.style
    switch (n.type) {
      case "text":
        push(n.text, style)
        break
      case "softbreak":
        push(" ", style)
        break
      case "hardbreak":
        push("\n", style)
        break
      case "code":
        push(n.text, { ...style, code: true })
        break
      case "html":
        push(n.text.replace(/\n/g, " "), style)
        break
      case "strong":
        stack.push({ node: n.first, style: { ...style, bold: true } })
        break
      case "em":
        stack.push({ node: n.first, style: { ...style, italic: true } })
        break
      case "del":
        stack.push({ node: n.first, style: { ...style, strike: true } })
        break
      case "link": {
        const next: Style = { ...style, href: clean(n.href) }
        if (n.title) next.title = clean(n.title).replace(/\n/g, " ")
        stack.push({ node: n.first, style: next })
        break
      }
      case "image": {
        const src = clean(n.href)
        const alt = plainText(n)
        push(alt.length > 0 ? alt : src, { ...style, image: src })
        break
      }
    }
  }
  for (const token of tokens) token.text = clean(token.text)
  const first = tokens[0]
  if (first && !first.code) {
    let i = 0
    while (i < first.text.length && isGap(first.text.charCodeAt(i))) i++
    if (i > 0) first.text = first.text.slice(i)
  }
  const last = tokens[tokens.length - 1]
  if (last && !last.code) {
    let e = last.text.length
    while (e > 0 && isGap(last.text.charCodeAt(e - 1))) e--
    if (e < last.text.length) last.text = last.text.slice(0, e)
  }
  return tokens.filter((token) => token.text.length > 0)
}

const textOf = (tokens: Inline[]): string => tokens.map((token) => token.text).join("")

// ---------------------------------------------------------------------------------------------
// Tree -> flat blocks

interface Context {
  quote: number
  depth: number
}

type Work = { block: Block; context: Context; index: number }

/** Flat blocks of a run of markdown blocks, in reading order. Iterative. */
function flatten(blocks: Block[], out: PageBlock[]): void {
  const stack: Work[] = []
  const pushAll = (list: Block[], context: Context, from = 0) => {
    for (let i = list.length - 1; i >= from; i--) stack.push({ block: list[i]!, context, index: i })
  }
  pushAll(blocks, { quote: 0, depth: 0 })
  while (stack.length > 0) {
    const { block: b, context, index } = stack.pop()!
    const line = b.line
    switch (b.kind) {
      case "paragraph": {
        const tokens = inlineTokens(b.inline as Node)
        out.push({ kind: "paragraph", text: textOf(tokens), tokens, ...context, line })
        break
      }
      case "heading": {
        const tokens = inlineTokens(b.inline as Node)
        out.push({ kind: "heading", text: textOf(tokens), tokens, level: b.level, ...context, line })
        break
      }
      case "code": {
        const info = clean(b.info)
        out.push({ kind: "code", lang: info.split(/\s+/)[0] ?? "", info: b.fenced ? info : "", fenced: b.fenced, lines: b.strings.map(clean), ...context, line })
        break
      }
      case "html": {
        const lines = b.strings.slice()
        while (lines.length > 0 && lines[lines.length - 1]!.trim().length === 0) lines.pop()
        out.push({ kind: "html", lines: lines.map(clean), ...context, line })
        break
      }
      case "hr":
        out.push({ kind: "hr", ...context, line })
        break
      case "table": {
        const cells = b.cellInlines as Node[][]
        const cell = (root: Node): Cell => {
          const tokens = inlineTokens(root)
          return { text: textOf(tokens), tokens }
        }
        out.push({
          kind: "table",
          align: b.align.slice(),
          header: cells[0]!.map(cell),
          rows: cells.slice(1).map((row) => row.map(cell)),
          rowLines: b.rowLines.slice(),
          ...context,
          line,
        })
        break
      }
      case "quote":
        pushAll(b.children, { quote: context.quote + 1, depth: context.depth })
        break
      case "list":
        pushAll(b.children, context)
        break
      case "item": {
        const list = b.parent!
        const first = b.children.find((c) => c.kind !== "defs")
        const head = first?.kind === "paragraph" ? first : undefined
        const tokens = head ? inlineTokens(head.inline as Node) : []
        const item: TextBlock = { kind: "item", text: textOf(tokens), tokens, ...context, line, ordered: list.ordered }
        if (list.ordered) item.number = list.start + index
        if (b.checked !== undefined) {
          item.checked = b.checked
          item.taskLine = b.taskLine
        }
        out.push(item)
        pushAll(head ? b.children.filter((c) => c !== head) : b.children, { quote: context.quote, depth: context.depth + 1 })
        break
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Page

/** Parse a page: markdown plus `:::` containers and `::widget` lines. Never throws on any string. */
export function parsePage(content: string, options: ParseOptions = {}): Page {
  let source = String(content ?? "").replace(/^﻿/, "")
  const front = FRONT_MATTER.exec(source.replace(/\r\n?/g, "\n"))
  let frontMatterLines = 0
  if (front) {
    frontMatterLines = front[0].split("\n").length - (front[0].endsWith("\n") ? 1 : 0)
    const lines = source.split(/\r\n|\r|\n/)
    for (let i = 0; i < frontMatterLines; i++) lines[i] = ""
    source = lines.join("\n")
  }
  const problems: Problem[] = []
  let nodes: PageNode[]
  try {
    const doc = parseDocument(source, { gfm: true, emptyTasks: true, directives: DIRECTIVES, wikiLinks: true, ...(options.markdown ?? {}) })
    const strays = doc.issues.filter((issue) => issue.kind === "stray-close").map((issue) => issue.line - 1)
    for (const issue of doc.issues) problems.push({ line: issue.line, message: message(issue) })
    nodes = build(doc.root.children, "", strays)
  } catch (error) {
    // Not expected (no hostile input threw); kept so a page always renders.
    const lines = source.split(/\r\n|\r|\n/)
    nodes = [{ kind: "markdown", id: "0", line: 0, endLine: lines.length - 1, blocks: lines.flatMap((text, line) => (text.trim() ? [{ kind: "paragraph" as const, text: clean(text), tokens: [{ text: clean(text) }], quote: 0, depth: 0, line }] : [])) }]
    problems.push({ line: 1, message: `shown as plain text: ${clean(String((error as Error)?.message ?? error)).slice(0, 80)}` })
  }
  if (options.locate === false) {
    walk(nodes, (node) => {
      if (node.kind !== "markdown") return
      for (const block of node.blocks) if (!(block.kind === "item" && block.taskLine !== undefined)) delete block.line
    })
  }
  problems.sort((a, b) => a.line - b.line)
  return { nodes, problems, frontMatterLines }
}

/** Directives -> nodes; the markdown between them -> one markdown node per run (a stray ':::' also ends a run). */
function build(blocks: Block[], parent: string, strays: number[]): PageNode[] {
  const nodes: PageNode[] = []
  let run: Block[] = []
  const id = () => (parent.length > 0 ? `${parent}.${nodes.length}` : String(nodes.length))
  const flush = () => {
    if (run.length === 0) return
    const out: PageBlock[] = []
    flatten(run, out)
    nodes.push({ kind: "markdown", id: id(), line: run[0]!.line, endLine: run[run.length - 1]!.endLine, blocks: out })
    run = []
  }
  for (const b of blocks) {
    if (b.kind === "directive") {
      flush()
      const here = id()
      const node: ContainerNode = { kind: "container", id: here, line: b.line, type: b.name, ...parseHeader(b.rest), children: [] }
      nodes.push(node)
      node.children = build(b.children, here, strays)
    } else if (b.kind === "leaf") {
      flush()
      nodes.push({ kind: "widget", id: id(), line: b.line, type: b.name, ...parseHeader(b.rest) })
    } else if (b.kind !== "defs") {
      const previous = run[run.length - 1]
      if (previous && strays.some((line) => line > previous.endLine && line < b.line)) flush()
      run.push(b)
    }
  }
  flush()
  return nodes
}

// ---------------------------------------------------------------------------------------------
// What the app reads

export interface Segment {
  key: string
  kind: "heading" | "paragraph" | "item" | "task" | "quote" | "code" | "cell" | "html"
  text: string
  tokens: Inline[]
  line?: number
}

export function walk(nodes: PageNode[], visit: (node: PageNode) => void): void {
  const stack = [...nodes].reverse()
  while (stack.length > 0) {
    const node = stack.pop()!
    visit(node)
    if (node.kind === "container") for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!)
  }
}

/** The commentable text units of a page in reading order; segments with no text are left out. */
export function segmentsOf(page: Page): Segment[] {
  const segments: Segment[] = []
  const push = (key: string, kind: Segment["kind"], text: string, tokens: Inline[], line?: number): void => {
    if (text.length > 0) segments.push(line === undefined ? { key, kind, text, tokens } : { key, kind, text, tokens, line })
  }
  walk(page.nodes, (node) => {
    if (node.kind !== "markdown") return
    node.blocks.forEach((block, index) => {
      const key = `${node.id}:${index}`
      switch (block.kind) {
        case "heading":
          push(`${key}:0`, "heading", block.text, block.tokens, block.line)
          break
        case "paragraph":
          push(`${key}:0`, block.quote > 0 ? "quote" : "paragraph", block.text, block.tokens, block.line)
          break
        case "item":
          push(`${key}:0`, block.checked === undefined ? "item" : "task", block.text, block.tokens, block.line)
          break
        case "code":
        case "html":
          block.lines.forEach((line, part) =>
            push(`${key}:${part}`, block.kind, line, [{ text: line }], block.line === undefined ? undefined : block.line + part + (block.kind === "code" && block.fenced ? 1 : 0)),
          )
          break
        case "table":
          ;[block.header, ...block.rows].forEach((row, r) =>
            row.forEach((cell, c) => push(`${key}:${r}.${c}`, "cell", cell.text, cell.tokens, block.line === undefined ? undefined : r === 0 ? block.line : block.rowLines?.[r - 1])),
          )
          break
        default:
          break
      }
    })
  })
  return segments
}

export function blocksOf(page: Page): PageBlock[] {
  const blocks: PageBlock[] = []
  walk(page.nodes, (node) => {
    if (node.kind === "markdown") blocks.push(...node.blocks)
  })
  return blocks
}

/** Container markers, then the box. Each alternative takes one character or one marker, so it cannot backtrack badly. */
const BOX = /^((?:[ \t>]|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*)\[([ xX])\]/

/** Flip the checkbox of the task whose box is on `line` (0-based); unchanged when the parser finds no task there. */
export function toggleTask(content: string, line: number): string {
  const isTask = blocksOf(parsePage(content)).some((block) => block.kind === "item" && block.taskLine === line)
  if (!isTask) return content
  const lines = content.split("\n")
  lines[line] = lines[line]!.replace(BOX, (_all, lead: string, mark: string) => `${lead}[${mark === " " ? "x" : " "}]`)
  return lines.join("\n")
}

// ---------------------------------------------------------------------------------------------
// Dump

const styleTag = (token: Inline): string =>
  [token.bold ? "b" : "", token.italic ? "i" : "", token.strike ? "s" : "", token.code ? "c" : "", token.href !== undefined ? `a=${token.href}` : "", token.image !== undefined ? `img=${token.image}` : ""]
    .filter(Boolean)
    .join(",")

export const dumpTokens = (tokens: Inline[]): string => tokens.map((token) => (styleTag(token) ? `{${styleTag(token)}|${token.text}}` : token.text)).join("")

const short = (value: string, max = 110): string => {
  const one = JSON.stringify(value).slice(1, -1)
  return one.length > max ? `${one.slice(0, max)}…` : one
}

export function dumpBlock(block: PageBlock): string {
  const where = `${block.line === undefined ? "  ?" : String(block.line + 1).padStart(3)} ${">".repeat(Math.min(block.quote, 40))}${"  ".repeat(Math.min(block.depth, 40))}`
  switch (block.kind) {
    case "heading":
      return `${where}h${block.level} ${short(dumpTokens(block.tokens))}`
    case "paragraph":
      return `${where}p  ${short(dumpTokens(block.tokens))}`
    case "item": {
      const marker = block.ordered ? `${block.number}.` : "-"
      const box = block.checked === undefined ? "" : ` [${block.checked ? "x" : " "}]@${block.taskLine === undefined ? "?" : block.taskLine + 1}`
      return `${where}${marker}${box} ${short(dumpTokens(block.tokens))}`
    }
    case "code":
      return `${where}code lang=${JSON.stringify(block.lang)} info=${JSON.stringify(block.info)} ${block.lines.length} lines: ${short(block.lines.join("⏎"), 70)}`
    case "table":
      return `${where}table align=[${block.align.map((value) => value ?? "-").join(",")}] ${short([block.header, ...block.rows].map((row) => row.map((cell) => dumpTokens(cell.tokens)).join(" | ")).join(" ⏎ "), 90)}`
    case "html":
      return `${where}html ${short(block.lines.join("⏎"), 90)}`
    case "hr":
      return `${where}hr`
  }
}

export function dumpPage(page: Page): string {
  const out: string[] = []
  const visit = (nodes: PageNode[], indent: string): void => {
    for (const node of nodes) {
      if (node.kind === "markdown") {
        out.push(`${indent}[${node.id}] markdown lines ${node.line + 1}-${node.endLine + 1}`)
        for (const block of node.blocks) out.push(`${indent}  ${dumpBlock(block)}`)
      } else if (node.kind === "widget") {
        out.push(`${indent}[${node.id}] ::${node.type} line ${node.line + 1} title=${JSON.stringify(node.title)} attrs=${JSON.stringify(node.attrs)}`)
      } else {
        out.push(`${indent}[${node.id}] ::: ${node.type} line ${node.line + 1} title=${JSON.stringify(node.title)} attrs=${JSON.stringify(node.attrs)}`)
        visit(node.children, `${indent}    `)
      }
    }
  }
  visit(page.nodes, "")
  for (const problem of page.problems) out.push(`problem line ${problem.line}: ${problem.message}`)
  return out.join("\n")
}

/** Markdown only (no front matter, no directives), GFM on: the flat blocks. For comparisons with other parsers. */
export function markdownBlocks(source: string, options: DocumentOptions = {}): PageBlock[] {
  const out: PageBlock[] = []
  flatten(parseDocument(source, { gfm: true, emptyTasks: true, ...options }).root.children, out)
  return out
}
