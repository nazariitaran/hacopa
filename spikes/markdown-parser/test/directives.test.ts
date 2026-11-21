/** `:::` container and `::widget` tests on the block tree, printed with 1-based lines. */
import { describe, expect, test } from "bun:test"
import { parseDocument as parse0, type Block } from "../src/segments"

const directives = { containers: ["tabs", "tab", "details", "callout"], leaves: ["items", "progress", "plan"] }
const parseDocument = (md: string, options: { directives?: typeof directives } = {}) => {
  const doc = parse0(md, { gfm: true, ...options })
  return { blocks: doc.root.children, issues: doc.issues, refs: doc.refs }
}
const parse = (md: string) => parseDocument(md, { directives })
const lit = (b: Block) => (b.strings.length ? b.strings.join("\n") + "\n" : "")
/** Compact tree: directives as name@line{...}, leaves as ::name@line, other blocks as type@line */
const tree = (blocks: Block[]): string =>
  blocks
    .filter((b) => b.kind !== "defs")
    .map((b) => {
      if (b.kind === "directive") return `${b.name}@${b.line + 1}${b.closed ? "" : "!"}{${tree(b.children)}}`
      if (b.kind === "leaf") return `::${b.name}@${b.line + 1}`
      if (b.kind === "code") return `code@${b.line + 1}(${lit(b).replace(/\n/g, "⏎")})`
      if (b.kind === "html") return `html@${b.line + 1}(${b.strings.join("⏎")})`
      if (b.kind === "quote") return `quote@${b.line + 1}{${tree(b.children)}}`
      if (b.kind === "list") return `list@${b.line + 1}{${b.children.map((i) => `item@${i.line + 1}{${tree(i.children)}}`).join(" ")}}`
      return `${b.kind}@${b.line + 1}`
    })
    .join(" ")
const issues = (md: string) => parse(md).issues.map((i) => `${i.kind}@${i.line}`)
describe("::: inside code is code: one set of fence rules", () => {
  test("backtick, tilde, longer fence holding a shorter one, indented fence", () => {
    expect(tree(parse("```\n::: tabs\n::items\n:::\n```\nafter").blocks)).toBe("code@1(::: tabs⏎::items⏎:::⏎) paragraph@6")
    expect(tree(parse("~~~\n:::\n~~~").blocks)).toBe("code@1(:::⏎)")
    expect(tree(parse("````md\n```\n::: tabs\n```\n````").blocks)).toBe("code@1(```⏎::: tabs⏎```⏎)")
    expect(tree(parse("   ```\n   ::plan\n   ```").blocks)).toBe("code@1(::plan⏎)")
  })
  test("a fence in a list item or a quote holds the directive line while it is open, and ends with its container", () => {
    expect(tree(parse("- a\n  ```\n  ::: tabs\n  ```").blocks)).toBe("list@1{item@1{paragraph@1 code@2(::: tabs⏎)}}")
    expect(tree(parse("> ```\n> ::items\n> ```").blocks)).toBe("quote@1{code@1(::items⏎)}")
    expect(tree(parse("> ```\n> code\n::items\nafter").blocks)).toBe("quote@1{code@1(code⏎)} ::items@3 paragraph@4")
    expect(tree(parse("- a\n  ```\n  code\n::items").blocks)).toBe("list@1{item@1{paragraph@1 code@2(code⏎)}} ::items@4")
  })
  test("an unclosed fence takes the rest of the page, ':::' included, and both are reported", () => {
    const doc = parse("::: details x\n```\ncode\n:::\n")
    expect(tree(doc.blocks)).toBe("details@1!{code@2(code⏎:::⏎)}")
    expect(issues("::: details x\n```\ncode\n:::\n")).toEqual(["unclosed-directive@1", "unclosed-fence@2"])
  })
  test("four columns of indent is indented code, not a directive", () => {
    expect(tree(parse("para\n\n    ::items\n\n::items").blocks)).toBe("paragraph@1 code@3(::items⏎) ::items@5")
  })
  test("HTML blocks hold directive lines like code does, every CommonMark kind", () => {
    expect(tree(parse("<!-- a\n::: tabs\n-->\nafter").blocks)).toBe("html@1(<!-- a⏎::: tabs⏎-->) paragraph@4")
    expect(tree(parse("<div>\n::items\n</div>\n\n::items").blocks)).toBe("html@1(<div>⏎::items⏎</div>) ::items@5")
    expect(tree(parse("<custom-tag>\n::items\n</custom-tag>").blocks)).toBe("html@1(<custom-tag>⏎::items⏎</custom-tag>)")
    expect(issues("<!-- never closed\n::items")).toEqual(["unclosed-html@1"])
  })
})

describe("quotes and lists", () => {
  test("in a quote a directive line is text", () => {
    expect(tree(parse("> ::: tabs\n> ::items\n> > :::").blocks)).toBe("quote@1{paragraph@1 quote@3{paragraph@3}}")
  })
  test("a directive line ends the quote, list and paragraph it would continue lazily", () => {
    expect(tree(parse("> a\n::items\nb").blocks)).toBe("quote@1{paragraph@1} ::items@2 paragraph@3")
    expect(tree(parse("- a\n::items\n- b").blocks)).toBe("list@1{item@1{paragraph@1}} ::items@2 list@3{item@3{paragraph@3}}")
    expect(tree(parse("Title\n::items\n===").blocks)).toBe("paragraph@1 ::items@2 paragraph@3")
  })
  test("indented up to three columns under a list item it is live and ends the list", () => {
    expect(tree(parse("- a\n\n  ::items\n- b").blocks)).toBe("list@1{item@1{paragraph@1}} ::items@3 list@4{item@4{paragraph@4}}")
    expect(tree(parse("- a\n  ::: tabs\n  - b\n  :::\n- c").blocks)).toBe("list@1{item@1{paragraph@1}} tabs@2{list@3{item@3{paragraph@3}}} list@5{item@5{paragraph@5}}")
  })
  test("lists and quotes inside containers keep their lines; task lines too", () => {
    const doc = parse("::: tabs\n::: tab A\n> - [ ] q\n>   - [x] r\n:::\n:::")
    expect(tree(doc.blocks)).toBe("tabs@1{tab@2{quote@3{list@3{item@3{paragraph@3 list@4{item@4{paragraph@4}}}}}}}")
    const tab = (doc.blocks[0] as any).children[0]
    const outer = tab.children[0].children[0].children[0]
    expect([outer.checked, outer.taskLine + 1, outer.children[1].children[0].checked, outer.children[1].children[0].taskLine + 1]).toEqual([false, 3, true, 4])
  })
})

describe("containers", () => {
  test("nest, close innermost first, carry name and the rest of the line", () => {
    const doc = parse("::: tabs\n::: tab One\na\n::items status=todo Next\n:::\n::: tab Two\n::: details More\nb\n:::\n:::\n:::\n::progress")
    expect(tree(doc.blocks)).toBe("tabs@1{tab@2{paragraph@3 ::items@4} tab@6{details@7{paragraph@8}}} ::progress@12")
    expect((doc.blocks[0] as any).children[0].rest).toBe(" One")
    expect(doc.issues).toEqual([])
  })
  test("unclosed at the end, stray close, unknown names", () => {
    expect(tree(parse("intro\n::: details x\ntext").blocks)).toBe("paragraph@1 details@2!{paragraph@3}")
    expect(issues("intro\n::: details x\ntext")).toEqual(["unclosed-directive@2"])
    expect(tree(parse("a\n:::\nb").blocks)).toBe("paragraph@1 paragraph@3")
    expect(issues("a\n:::\nb")).toEqual(["stray-close@2"])
    expect(tree(parse("::nope x\n::: wat\ntext").blocks)).toBe("paragraph@1")
    expect(issues("::nope x\n::: wat\ntext")).toEqual(["unknown-leaf@1", "unknown-container@2"])
  })
  test("nesting deeper than 32 is text, with an issue", () => {
    const doc = parse("::: details\n".repeat(40))
    let depth = 0
    for (let b: any = doc.blocks[0]; b && b.kind === "directive"; b = b.children[0]) depth++
    expect(depth).toBe(32)
    expect(doc.issues.filter((i) => i.kind === "too-deep").length).toBe(8)
  })
  test("link definitions are page-wide across containers, first wins", () => {
    const doc = parseDocument("[a][r]\n::: details\n[b][r]\n\n[r]: /first\n:::\n[r]: /second", { directives })
    const href = (b: any) => b.inline.first.href
    expect([href(doc.blocks[0]), href((doc.blocks[1] as any).children[0])]).toEqual(["/first", "/first"])
  })
  test("off unless asked for", () => {
    expect(tree(parseDocument("::: tabs\n::items\n:::").blocks)).toBe("paragraph@1")
  })
})
