// Differential fuzz: random pages of CommonMark and GFM constructs, our HTML against
// commonmark.js 0.31.2 and micromark. Shared by the bounded test and scripts/fuzz-markdown.ts.
import { HtmlRenderer, Parser } from "commonmark";
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import { pick, random } from "./gen.ts";
import { toHtml } from "./html.ts";

const BLOCK = [
  ...["", "", "", "", "> ", ">", "> > ", "- ", "* ", "+ ", "1. ", "2) ", "- [ ] ", "  ", "   "],
  ...["    ", "\t", "  - ", "    - ", "# ", "## ", "###### ", "```", "~~~", "````", "---", "***"],
  ...["===", "- - -", "[a]: /x", "[b]: <y z> 'T'", "<div>", "</div>", "<!--", "-->", "<pre>"],
  ...["</pre>", "<custom>", "<?p ?>", "|"],
];
const INLINE = [
  ...["foo", "bar", " ", " ", "  ", "*", "**", "***", "_", "__", "`", "``", "[", "]", "(", ")"],
  ...["![", "<", ">", "&amp;", "&#35;", "&#x41;", "&bogus;", "&copy", "\\*", "\\", "\\["],
  ...["http://x.y", "<http://a.b/c>", "<a@b.co>", "<span>", "</span>", "<!-- c -->", "[a]"],
  ...["[a][]", "[b][a]", '[x](/u "t")', "[x](<a b>)", "[x](/u(v))", '"', "'", "a_b", "*a*"],
  ...["**b**", "_c_", "~", "\t", "#", "-->", "[^1]", "ü", "😀", "."],
];
const GFM_LINES = [
  ...["| a | b |", "|---|---|", "| 1 | 2 |", "|:-|-:|", "a | b", "--|--", "| x |", "|---|"],
  ...["| `c\\|d` | e |", "| **b** | ~~s~~ |", "- [ ] t", "- [x] done", "* [X] x", "1. [ ] o"],
  ...["  - [ ] n", "> - [ ] q", "- [ ]", "[ ] no", "~~del~~", "~one~", "~~~not", "a ~~b~~c"],
  ...["**~~x~~**", "www.x.io", "see https://a.b/c?d=1.", "(https://a.b/(c))", "me@x.io"],
  ...["<https://a.b>", "[https://a.b](u)", "x_y@a.b", "foo", "bar *em*", "", "", "> q", "- i"],
  ...["    code", "# h", "```", "---"],
];

/**
 * The differences from commonmark.js that are explained, each checked by changing the input or
 * the reference output and comparing again.
 */
export const DEVIATIONS = {
  astral:
    "every non-BMP character replaced by §, a BMP punctuation character, and we agree: CommonMark " +
    "0.31.2 counts Unicode symbols (category S) as punctuation next to * and _; commonmark.js and " +
    "micromark test one UTF-16 unit, so an emoji is not punctuation there",
  tab:
    "trailing white space holding a tab on a link definition's line replaced by a space, and " +
    "we agree: the spec allows spaces or tabs after a link definition; commonmark.js refuses a " +
    "definition followed by a tab, micromark accepts it",
  "astral+tab": "both of the above",
  emptyP:
    "commonmark.js prints <p></p> for a paragraph that held only link definitions; nothing else does",
  micromark: "micromark prints our HTML, white space between tags aside (outside <pre> and <code>)",
} as const;

export type Deviation = keyof typeof DEVIATIONS;

export interface CommonMarkRun {
  readonly cases: number;
  readonly seed: number;
  readonly differ: number;
  readonly explained: Record<Deviation, number>;
  /** Differences no deviation explains, each with the three outputs. */
  readonly unexplained: string[];
  readonly threw: string[];
  readonly ms: number;
}

const reference = (md: string) => new HtmlRenderer().render(new Parser().parse(md));
const micromarkHtml = (md: string) => micromark(md, { allowDangerousHtml: true });
const VERBATIM = /(<pre>[\s\S]*?<\/pre>|<code>[\s\S]*?<\/code>)/;

/**
 * White space between two tags, and before the first and after the last, removed; `<pre>` and
 * `<code>` keep theirs.
 */
export function betweenTags(h: string): string {
  return h
    .trim()
    .split(VERBATIM)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/>\s+</g, "><")))
    .join("");
}

const ASTRAL = /[\u{10000}-\u{10FFFF}]/gu;
/** Trailing white space holding a tab, on a line that holds a link definition. */
const DEFINITION_TABS =
  /^((?:[ \t>]|[-+*](?=[ \t])|\d{1,9}[.)](?=[ \t]))*\[[^\]\n]+\]:[^\n]*?)[ \t]*\t[ \t]*$/gm;
const untab = (md: string) => md.replace(DEFINITION_TABS, "$1 ");
const noEmptyP = (h: string) => h.replace(/<p><\/p>\n/g, "");
const ours = (md: string) => toHtml(md, { gfm: false });
const agree = (md: string) => ours(md) === noEmptyP(reference(md));

function classify(md: string, mine: string, theirs: string): Deviation | undefined {
  const astral = md.replace(ASTRAL, "§");
  const tab = untab(md);
  const both = untab(astral);
  if (mine === noEmptyP(theirs)) return "emptyP";
  if (astral !== md && agree(astral)) return "astral";
  if (tab !== md && agree(tab)) return "tab";
  if (both !== md && agree(both)) return "astral+tab";
  if (betweenTags(micromarkHtml(md)) === betweenTags(mine)) return "micromark";
  return undefined;
}

/** Random pages built from CommonMark constructs, GFM and `:::` blocks off. */
export function fuzzCommonMark(cases: number, seed: number): CommonMarkRun {
  const next = random(seed);
  const page = (): string => {
    const lines: string[] = [];
    const n = 1 + Math.floor(next() * 8);
    for (let i = 0; i < n; i++) {
      let line = pick(next, BLOCK);
      if (next() < 0.3) line += pick(next, BLOCK);
      const words = Math.floor(next() * 6);
      for (let w = 0; w < words; w++) line += pick(next, INLINE);
      lines.push(line);
    }
    return lines.join("\n");
  };
  const explained: Record<Deviation, number> = {
    astral: 0,
    tab: 0,
    "astral+tab": 0,
    emptyP: 0,
    micromark: 0,
  };
  const unexplained: string[] = [];
  const threw: string[] = [];
  let differ = 0;
  const started = performance.now();
  for (let i = 0; i < cases; i++) {
    const md = page();
    let mine: string;
    try {
      mine = ours(md);
    } catch (error) {
      threw.push(`${JSON.stringify(md)}: ${error}`);
      continue;
    }
    const theirs = reference(md);
    if (mine === theirs) continue;
    differ++;
    const kind = classify(md, mine, theirs);
    if (kind !== undefined) explained[kind]++;
    else {
      unexplained.push(
        `${JSON.stringify(md)}\n    commonmark.js ${JSON.stringify(theirs)}\n` +
          `    micromark     ${JSON.stringify(micromarkHtml(md))}\n    ours          ${JSON.stringify(mine)}`,
      );
    }
  }
  unexplained.sort((a, b) => a.length - b.length);
  return { cases, seed, differ, explained, unexplained, threw, ms: performance.now() - started };
}

/** The differences from micromark with its GFM extension that are explained. */
export const GFM_DEVIATIONS = {
  taskBreak:
    "the white space right after a task box is one space: the task's text starts at its first " +
    "character, so when it starts on the next line micromark keeps that line break and we do not",
} as const;

export type GfmDeviation = keyof typeof GFM_DEVIATIONS;

export interface GfmRun {
  readonly cases: number;
  readonly seed: number;
  readonly differ: number;
  readonly explained: Record<GfmDeviation, number>;
  /** Differences no deviation explains, each with both outputs. */
  readonly differences: string[];
  readonly threw: string[];
  readonly ms: number;
}

const TASK_BOX_SPACE = /(<input [^>]*\/>)\s+/g;
const oneSpaceAfterBox = (h: string) => h.replace(TASK_BOX_SPACE, "$1 ");

/**
 * Random pages of GFM tables, task items, strikethrough and bare URLs mixed with CommonMark lines,
 * against micromark with its GFM extension, white space between tags ignored.
 */
export function fuzzGfm(cases: number, seed: number): GfmRun {
  const next = random(seed);
  const differences: string[] = [];
  const explained: Record<GfmDeviation, number> = { taskBreak: 0 };
  const threw: string[] = [];
  let differ = 0;
  const started = performance.now();
  for (let i = 0; i < cases; i++) {
    const n = 1 + Math.floor(next() * 7);
    const md = Array.from({ length: n }, () => pick(next, GFM_LINES)).join("\n");
    let mine: string;
    try {
      mine = toHtml(md, { gfm: true }, "micromark");
    } catch (error) {
      threw.push(`${JSON.stringify(md)}: ${error}`);
      continue;
    }
    const theirs = micromark(md, {
      allowDangerousHtml: true,
      extensions: [gfm()],
      htmlExtensions: [gfmHtml()],
    });
    if (betweenTags(mine) === betweenTags(theirs)) continue;
    differ++;
    if (betweenTags(oneSpaceAfterBox(mine)) === betweenTags(oneSpaceAfterBox(theirs))) {
      explained.taskBreak++;
      continue;
    }
    differences.push(
      `${JSON.stringify(md)}\n    micromark-gfm ${JSON.stringify(theirs)}\n    ours          ${JSON.stringify(mine)}`,
    );
  }
  differences.sort((a, b) => a.length - b.length);
  return { cases, seed, differ, explained, differences, threw, ms: performance.now() - started };
}
