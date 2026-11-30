import { describe, expect, test } from "bun:test";
import type { Block } from "../../../src/core/markdown/blocks.ts";
import {
  blocksOf,
  type DocumentOptions,
  PAGE_BLOCKS,
  type PageNode,
  parseDocument,
  parsePage,
  segmentsOf,
} from "../../../src/core/markdown/segments.ts";
import { ALL_PAGES } from "../../fixtures/markdown/samples.ts";
import { controlStrings } from "./control.ts";
import { dumpTokens } from "./dump.ts";
import { pages } from "./gen.ts";

const parse = (md: string, options: DocumentOptions = { directives: PAGE_BLOCKS }) => {
  const doc = parseDocument(md, { gfm: true, ...options });
  return { blocks: doc.root.children, issues: doc.issues };
};
const lit = (b: Block) => (b.strings.length ? `${b.strings.join("\n")}\n` : "");

/** A compact tree: `:::` blocks as name@line{...}, `::` blocks as ::name@line, others kind@line. */
const tree = (blocks: Block[]): string =>
  blocks
    .filter((b) => b.kind !== "defs")
    .map((b) => {
      const at = b.line + 1;
      if (b.kind === "directive")
        return `${b.name}@${at}${b.closed ? "" : "!"}{${tree(b.children)}}`;
      if (b.kind === "leaf") return `::${b.name}@${at}`;
      if (b.kind === "code") return `code@${at}(${lit(b).replace(/\n/g, "⏎")})`;
      if (b.kind === "html") return `html@${at}(${b.strings.join("⏎")})`;
      if (b.kind === "quote") return `quote@${at}{${tree(b.children)}}`;
      if (b.kind === "list") {
        return `list@${at}{${b.children.map((i) => `item@${i.line + 1}{${tree(i.children)}}`).join(" ")}}`;
      }
      return `${b.kind}@${at}`;
    })
    .join(" ");
const issues = (md: string) => parse(md).issues.map((i) => `${i.rule}@${i.line}`);

describe("::: inside code is code: one set of fence rules", () => {
  test("backtick, tilde, longer fence holding a shorter one, indented fence", () => {
    expect(tree(parse("```\n::: tabs\n::ticket-list\n:::\n```\nafter").blocks)).toBe(
      "code@1(::: tabs⏎::ticket-list⏎:::⏎) paragraph@6",
    );
    expect(tree(parse("~~~\n:::\n~~~").blocks)).toBe("code@1(:::⏎)");
    expect(tree(parse("````md\n```\n::: tabs\n```\n````").blocks)).toBe(
      "code@1(```⏎::: tabs⏎```⏎)",
    );
    expect(tree(parse("   ```\n   ::progress\n   ```").blocks)).toBe("code@1(::progress⏎)");
  });

  test("a fence in a list item or a quote holds a ::: line while open, and ends with its container", () => {
    expect(tree(parse("- a\n  ```\n  ::: tabs\n  ```").blocks)).toBe(
      "list@1{item@1{paragraph@1 code@2(::: tabs⏎)}}",
    );
    expect(tree(parse("> ```\n> ::ticket-list\n> ```").blocks)).toBe(
      "quote@1{code@1(::ticket-list⏎)}",
    );
    expect(tree(parse("> ```\n> code\n::ticket-list\nafter").blocks)).toBe(
      "quote@1{code@1(code⏎)} ::ticket-list@3 paragraph@4",
    );
    expect(tree(parse("- a\n  ```\n  code\n::ticket-list").blocks)).toBe(
      "list@1{item@1{paragraph@1 code@2(code⏎)}} ::ticket-list@4",
    );
  });

  test("an unclosed fence takes the rest of the page, ':::' included, and both are reported", () => {
    expect(tree(parse("::: details x\n```\ncode\n:::\n").blocks)).toBe(
      "details@1!{code@2(code⏎:::⏎)}",
    );
    expect(issues("::: details x\n```\ncode\n:::\n")).toEqual([
      "unclosed-block@1",
      "unclosed-fence@2",
    ]);
  });

  test("four columns of indent is indented code, not a block", () => {
    expect(tree(parse("para\n\n    ::ticket-list\n\n::ticket-list").blocks)).toBe(
      "paragraph@1 code@3(::ticket-list⏎) ::ticket-list@5",
    );
  });

  test("HTML blocks hold ::: lines as code does, every CommonMark kind", () => {
    expect(tree(parse("<!-- a\n::: tabs\n-->\nafter").blocks)).toBe(
      "html@1(<!-- a⏎::: tabs⏎-->) paragraph@4",
    );
    expect(tree(parse("<div>\n::ticket-list\n</div>\n\n::ticket-list").blocks)).toBe(
      "html@1(<div>⏎::ticket-list⏎</div>) ::ticket-list@5",
    );
    expect(tree(parse("<custom-tag>\n::ticket-list\n</custom-tag>").blocks)).toBe(
      "html@1(<custom-tag>⏎::ticket-list⏎</custom-tag>)",
    );
    expect(issues("<!-- never closed\n::ticket-list")).toEqual(["unclosed-html@1"]);
  });
});

describe("quotes and lists", () => {
  test("in a quote a ::: line is text", () => {
    expect(tree(parse("> ::: tabs\n> ::ticket-list\n> > :::").blocks)).toBe(
      "quote@1{paragraph@1 quote@3{paragraph@3}}",
    );
  });

  test("a ::: line ends the quote, list and paragraph it would continue lazily", () => {
    expect(tree(parse("> a\n::ticket-list\nb").blocks)).toBe(
      "quote@1{paragraph@1} ::ticket-list@2 paragraph@3",
    );
    expect(tree(parse("- a\n::ticket-list\n- b").blocks)).toBe(
      "list@1{item@1{paragraph@1}} ::ticket-list@2 list@3{item@3{paragraph@3}}",
    );
    expect(tree(parse("Title\n::ticket-list\n===").blocks)).toBe(
      "paragraph@1 ::ticket-list@2 paragraph@3",
    );
  });

  test("indented up to three columns under a list item it is live and ends the list", () => {
    expect(tree(parse("- a\n\n  ::ticket-list\n- b").blocks)).toBe(
      "list@1{item@1{paragraph@1}} ::ticket-list@3 list@4{item@4{paragraph@4}}",
    );
    expect(tree(parse("- a\n  ::: tabs\n  - b\n  :::\n- c").blocks)).toBe(
      "list@1{item@1{paragraph@1}} tabs@2{list@3{item@3{paragraph@3}}} list@5{item@5{paragraph@5}}",
    );
  });

  test("lists and quotes inside blocks keep their lines; task lines too", () => {
    const doc = parse("::: tabs\n::: tab A\n> - [ ] q\n>   - [x] r\n:::\n:::");
    expect(tree(doc.blocks)).toBe(
      "tabs@1{tab@2{quote@3{list@3{item@3{paragraph@3 list@4{item@4{paragraph@4}}}}}}}",
    );
    const outer = doc.blocks[0]?.children[0]?.children[0]?.children[0]?.children[0];
    const inner = outer?.children[1]?.children[0];
    expect([outer?.checked, (outer?.taskLine ?? 0) + 1]).toEqual([false, 3]);
    expect([inner?.checked, (inner?.taskLine ?? 0) + 1]).toEqual([true, 4]);
  });
});

describe("blocks", () => {
  test("nest, close innermost first, carry the name and the rest of the line", () => {
    const doc = parse(
      "::: tabs\n::: tab One\na\n::ticket-list status=todo Next\n:::\n::: tab Two\n" +
        "::: details More\nb\n:::\n:::\n:::\n::progress",
    );
    expect(tree(doc.blocks)).toBe(
      "tabs@1{tab@2{paragraph@3 ::ticket-list@4} tab@6{details@7{paragraph@8}}} ::progress@12",
    );
    expect(doc.blocks[0]?.children[0]?.rest).toBe(" One");
    expect(doc.issues).toEqual([]);
  });

  test("every block name of the syntax is known", () => {
    const md = [
      "::: tabs",
      "::: tab A",
      ":::",
      ":::",
      "::: details B open=yes",
      ":::",
      "::: callout tone=tip C",
      ":::",
      "::: columns",
      "::: column",
      ":::",
      ":::",
      "::ticket-list status=todo",
      "::ticket-table columns=id,title sort=title desc=yes",
      "::progress tag=docs",
    ].join("\n");
    expect(tree(parse(md).blocks)).toBe(
      "tabs@1{tab@2{}} details@5{} callout@7{} columns@9{column@10{}} ::ticket-list@13 " +
        "::ticket-table@14 ::progress@15",
    );
    expect(parse(md).issues).toEqual([]);
  });

  test("unclosed at the end, stray close, unknown names", () => {
    expect(tree(parse("intro\n::: details x\ntext").blocks)).toBe(
      "paragraph@1 details@2!{paragraph@3}",
    );
    expect(issues("intro\n::: details x\ntext")).toEqual(["unclosed-block@2"]);
    expect(tree(parse("a\n:::\nb").blocks)).toBe("paragraph@1 paragraph@3");
    expect(issues("a\n:::\nb")).toEqual(["stray-close@2"]);
    expect(tree(parse("::nope x\n::: wat\ntext").blocks)).toBe("paragraph@1");
    expect(issues("::nope x\n::: wat\ntext")).toEqual(["unknown-block@1", "unknown-block@2"]);
    expect(issues("::items\n::graph\n::table\n::: image")).toEqual([
      "unknown-block@1",
      "unknown-block@2",
      "unknown-block@3",
      "unknown-block@4",
    ]);
  });

  test("nesting deeper than 32 is text, with a problem", () => {
    const doc = parse("::: details\n".repeat(40));
    let depth = 0;
    for (let b = doc.blocks[0]; b?.kind === "directive"; b = b.children[0]) depth++;
    expect(depth).toBe(32);
    expect(doc.issues.filter((i) => i.rule === "too-deep").length).toBe(8);
  });

  test("link definitions are page-wide across blocks, the first wins", () => {
    const doc = parse("[a][r]\n::: details\n[b][r]\n\n[r]: /first\n:::\n[r]: /second");
    const href = (b: Block | undefined) => b?.inline?.first?.href;
    expect([href(doc.blocks[0]), href(doc.blocks[1]?.children[0])]).toEqual(["/first", "/first"]);
  });

  test("off unless asked for", () => {
    expect(tree(parse("::: tabs\n::ticket-list\n:::", {}).blocks)).toBe("paragraph@1");
  });

  test("random pages: every line that looks like a block is one, a close, code or HTML, or reported", () => {
    const looks = /^ {0,3}(?::::[ \t]*(?:[A-Za-z][\w-]*.*)?|::[A-Za-z][\w-]*.*)$/;
    const unaccounted: string[] = [];
    let seen = 0;
    for (const content of pages(20_000, 99)) {
      const doc = parseDocument(content, { gfm: true, emptyTasks: true, directives: PAGE_BLOCKS });
      const used = new Set<number>();
      const inside = new Set<number>();
      const stack: Block[] = [...doc.root.children];
      for (let b = stack.pop(); b !== undefined; b = stack.pop()) {
        if (b.kind === "directive") {
          used.add(b.line);
          if (b.closed) used.add(b.endLine);
        }
        if (b.kind === "leaf") used.add(b.line);
        if (b.kind === "code" || b.kind === "html") {
          for (let l = b.line; l <= b.endLine; l++) inside.add(l);
        }
        stack.push(...b.children);
      }
      const reported = new Set(doc.issues.map((i) => i.line - 1));
      for (const [i, line] of content.split("\n").entries()) {
        if (!looks.test(line)) continue;
        seen++;
        if (!used.has(i) && !inside.has(i) && !reported.has(i)) {
          unaccounted.push(`${JSON.stringify(content)} line ${i + 1}`);
        }
      }
    }
    expect(seen).toBeGreaterThan(10_000);
    expect(unaccounted.slice(0, 5)).toEqual([]);
  });
});

/** Container and one-line nodes as name@line[title]{attrs}, with what a container holds. */
function outline(nodes: PageNode[]): string {
  return nodes
    .map((node) => {
      if (node.kind === "markdown") return `md@${node.line + 1}`;
      const head = `${node.name}@${node.line + 1}[${node.title}]${JSON.stringify(node.attrs)}`;
      return node.kind === "container" ? `${head}{${outline(node.children)}}` : `::${head}`;
    })
    .join(" ");
}

describe("the page", () => {
  test("blocks carry their title and attributes; a quoted value keeps its spaces", () => {
    const page = parsePage(
      'intro\n::: callout tone=warning Mind the gap\ntext\n:::\n::ticket-list assignee="Ada L" limit=5 Next up',
    );
    expect(outline(page.nodes)).toBe(
      'md@1 callout@2[Mind the gap]{"tone":"warning"}{md@3} ' +
        '::ticket-list@5[Next up]{"assignee":"Ada L","limit":"5"}',
    );
    expect(page.problems).toEqual([]);
  });

  test("each problem carries its rule, its 1-based line and a message", () => {
    const page = parsePage(["::graph x", ":::", "::: details", "<!-- open", "", "```"].join("\n"));
    expect(page.problems.map(({ line, rule }) => `${rule}@${line}`)).toEqual([
      "unknown-block@1",
      "stray-close@2",
      "unclosed-block@3",
      "unclosed-html@4",
    ]);
    expect(parsePage("```\ncode").problems).toEqual([
      { line: 1, rule: "unclosed-fence", message: "a code fence is never closed" },
    ]);
    expect(parsePage(`${"> ".repeat(120)}x`).problems.map((p) => p.rule)).toEqual(["too-deep"]);
    expect(
      parsePage("::: details\n".repeat(33)).problems.map((p) => `${p.rule}@${p.line}`),
    ).toEqual([...Array.from({ length: 32 }, (_, i) => `unclosed-block@${i + 1}`), "too-deep@33"]);
    for (const problem of page.problems) expect(problem.message.length).toBeGreaterThan(0);
  });

  test("after a line nested 100 deep, a top-level item or quote starts fresh", () => {
    const shape = (md: string) =>
      segmentsOf(parsePage(md)).map((s) => `${s.kind}@${s.line}:${s.text.slice(-3)}`);
    for (const [md, second] of [
      [`${"> ".repeat(100)}a\n- b`, "item@1:b"],
      [`${"- ".repeat(100)}a\n- b`, "item@1:b"],
      [`${"- ".repeat(100)}a\n> b`, "quote@1:b"],
    ] as const) {
      expect(parsePage(md).problems).toEqual([]);
      expect(shape(md).at(-1)).toBe(second);
    }
    expect(
      parsePage(`${"> ".repeat(100)}a\n${"> ".repeat(100)}> b`).problems.map((p) => p.line),
    ).toEqual([2]);
  });

  test("the torture and sample pages parse the same twice, every block located", () => {
    for (const { text } of ALL_PAGES) {
      const page = parsePage(text);
      expect(JSON.stringify(parsePage(text))).toBe(JSON.stringify(page));
      expect(blocksOf(page).filter((b) => b.line === undefined)).toEqual([]);
      expect(controlStrings([page, segmentsOf(page)])).toEqual([]);
    }
  });

  test("front matter is blanked out and keeps its lines", () => {
    const page = parsePage("---\nkind: rich\n---\n# Title\n\n- [ ] task");
    expect(page.frontMatterLines).toBe(3);
    expect(segmentsOf(page).map((s) => `${s.kind}@${s.line}:${s.text}`)).toEqual([
      "heading@3:Title",
      "task@5:task",
    ]);
  });
});

describe("wiki links", () => {
  const tokens = (md: string) => {
    const [segment] = segmentsOf(parsePage(md));
    return dumpTokens(segment?.tokens ?? []);
  };

  test("[[Name]] and [[Name|text]] link a page by its name", () => {
    expect(tokens("see [[Release plan]] now")).toBe("see {page=Release plan|Release plan} now");
    expect(tokens("see [[Release plan|the plan]]")).toBe("see {page=Release plan|the plan}");
    expect(tokens("[[ Spaced  |  shown ]]")).toBe("{page=Spaced|shown}");
  });

  test("[[#12]] and [[#12|text]] link a ticket by its id", () => {
    expect(tokens("blocked by [[#12]]")).toBe("blocked by {ticket=12|#12}");
    expect(tokens("[[#12|the parser]] first")).toBe("{ticket=12|the parser} first");
  });

  test("a link with a | has a label, even one that reads as its target", () => {
    const [segment] = segmentsOf(parsePage("[[#12|#12]] [[#012]] [[A|b]] [[A]]"));
    const links = (segment?.tokens ?? []).filter((token) => token.text.trim() !== "");
    expect(links).toEqual([
      { text: "#12", ticket: 12, label: true },
      { text: "#012", ticket: 12 },
      { text: "b", page: "A", label: true },
      { text: "A", page: "A" },
    ]);
  });

  test("wiki links side by side are tokens of their own", () => {
    expect(tokens("[[Old]][[Old]] [[#12]][[#12]]")).toBe(
      "{page=Old|Old}{page=Old|Old} {ticket=12|#12}{ticket=12|#12}",
    );
  });

  test("a # target that is no ticket id is a page name", () => {
    expect(tokens("[[#0]] [[#x1]] [[#99999999999999999999]]")).toBe(
      "{page=#0|#0} {page=#x1|#x1} {page=#99999999999999999999|#99999999999999999999}",
    );
  });

  test("a standard link stays a URL link, and a bare #12 stays text", () => {
    expect(tokens("[t](Name) and [u](#12) and step #12")).toBe(
      "{a=Name|t} and {a=#12|u} and step #12",
    );
  });

  test("an empty or unclosed wiki link is text", () => {
    expect(tokens("[[]] [[ |x]] [[a\nb]] [[open")).toBe("[[]] [[ |x]] [[a b]] [[open");
  });

  test("between [[ and ]] up to 1,024 characters make a link, and 1,025 are text", () => {
    const at = (n: number) => `[[${"a".repeat(n - 2)}|b]]`;
    expect(segmentsOf(parsePage(at(1024)))[0]?.tokens).toEqual([
      { text: "b", page: "a".repeat(1022), label: true },
    ]);
    expect(segmentsOf(parsePage(at(1025)))[0]?.tokens).toEqual([{ text: at(1025) }]);
  });

  test("inside a standard link's text a wiki link leaves that link as text", () => {
    expect(tokens("[see [[Page]]](/docs)")).toBe("[see {page=Page|Page}](/docs)");
    expect(tokens("[a [[#4]] b](u) [c](v)")).toBe("[a {ticket=4|#4} b](u) {a=v|c}");
  });

  test("inside an image's alt text a wiki link is the alt's text", () => {
    expect(tokens("![see [[Page]]](pic.png)")).toBe("{img=pic.png|see Page}");
  });

  test("an autolink inside a link's text nests in it, as in commonmark.js and micromark", () => {
    expect(tokens("[<https://a.com>](https://b.com)")).toBe("{a=https://a.com|https://a.com}");
  });

  test("delimiter flanking decodes a surrogate pair starting at U+D800", () => {
    // U+10100 (Aegean word separator line) encodes as 0xD800 0xDD00 and is Unicode punctuation.
    const sep = "\u{10100}";
    expect(sep.charCodeAt(0)).toBe(0xd800);
    expect(tokens(`${sep}_word_`)).toBe(`${sep}{i|word}`);
  });
});

describe("escape sequences and control characters", () => {
  const ESC = "\u001b";

  test("are stripped from every string the page hands out", () => {
    const md = [
      `# ${ESC}[1mtitle`,
      "",
      `[t${ESC}7](<u${ESC}8\u0008\u007f\u0085> "x${ESC}]0;title\u0007\u000c\u009b")[[P${ESC}c\u0085age]]\u0008`,
      "",
      `![a\u0081lt](<p\u0086ic.png>) [[#3|th\u000cree]]`,
      "",
      `\`\`\`${ESC}[1mjs\u007f`,
      `${ESC}[2Jcode\r`,
      "```",
      `::: callout ${ESC}[31mtone=t\u007fip${ESC}[0m T${ESC}[0m\u0008`,
      ":::",
      `::ticket-list assignee="A\u0085da" Next\u000c up`,
    ].join("\n");
    const page = parsePage(md);
    const segments = segmentsOf(page);
    expect(controlStrings([page, segments])).toEqual([]);
    const [heading, para, image, code] = segments;
    expect(heading?.text).toBe("title");
    expect(dumpTokens(para?.tokens ?? [])).toBe("{a=u|t}{page=Page|Page}");
    expect(para?.tokens[0]?.title).toBe("x");
    expect(dumpTokens(image?.tokens ?? [])).toBe("{img=pic.png|alt} {ticket=3|three}");
    expect(code?.text).toBe("code");
    expect(outline(page.nodes)).toContain('callout@10[T]{"tone":"tip"}');
    expect(outline(page.nodes)).toContain('ticket-list@12[Next up]{"assignee":"Ada"}');
  });

  test("a wiki link whose target or text is blank once stripped is text", () => {
    const [para] = segmentsOf(parsePage(`[[${ESC}7|click]] [[Page|${ESC}7]] [[${ESC}c]]`));
    expect(dumpTokens(para?.tokens ?? [])).toBe("[[|click]] [[Page|]] [[]]");
  });

  test("an image whose alt is blank once stripped shows its src", () => {
    const [para] = segmentsOf(parsePage(`![${ESC}7](pic.png)`));
    expect(dumpTokens(para?.tokens ?? [])).toBe("{img=pic.png|pic.png}");
  });

  test("newlines and tabs in content stay", () => {
    const [code] = segmentsOf(parsePage("```\n\ta\tb\n```"));
    expect(code?.text).toBe("\ta\tb");
    const [para] = segmentsOf(parsePage("a\\\nb"));
    expect(para?.text).toBe("a\nb");
  });
});
