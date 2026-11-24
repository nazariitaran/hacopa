// Seeded random pages for the fuzz, line, tick and block checks.

/** A small seeded generator (mulberry32), so every run of a check sees the same pages. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(next: () => number, items: readonly T[]): T {
  const item = items[Math.floor(next() * items.length)];
  if (item === undefined) throw new Error("pick from an empty list");
  return item;
}

/** Markdown fragments, GFM tables and task lines, and `:::` lines. */
const POOL = [
  "alpha",
  "beta *em* gamma",
  "[a]: /x",
  "[b]: /y 'T'",
  "[a]: /z",
  "see [a] and [b][a]",
  "> quote",
  "> > deep",
  ">",
  "> - quoted item",
  "> - [ ] quoted task",
  "> ```",
  "> ::ticket-list",
  "- item",
  "- ",
  "-",
  "  - nested",
  "    - deeper",
  "1. one",
  "2. two",
  "1) paren",
  "+ plus",
  "- [ ] task",
  "  - [x] done",
  "    1. [ ] third",
  "[ ] loose box",
  "```",
  "```js",
  "````",
  "~~~",
  "  ```",
  "   ~~~",
  "    code",
  "\tcode",
  "      deep code",
  "| a | b |",
  "|---|---|",
  "| 1 | 2 |",
  "<div>",
  "</div>",
  "<!-- c",
  "-->",
  "<pre>",
  "</pre>",
  "<custom>",
  "<span>inline</span> tail",
  "# head",
  "## head *two*",
  "===",
  "---",
  "***",
  "",
  "",
  "",
  "",
  "   ",
  "  cont",
  "lazy",
  "text  ",
  "&copy; x",
  "\\* y",
  "![img](x.png)",
  "https://x.y z",
  "[[Page]] and [[#3|three]]",
  "::ticket-list",
  "::ticket-table status=todo",
  "::progress tag=docs",
  "::nope x",
  "::: details x",
  "::: tabs",
  "::: tab A",
  "::: wat",
  ":::",
  "  ::ticket-list",
  "   :::",
  "    ::ticket-list",
  "- [x] done ~~old~~",
  "  - [ ]",
  "* [X] caps",
  "> 1. [ ] q",
  "  [ ] after marker",
  "-\t[ ] tab",
  "| x |",
  "|:-:|",
  "a | b",
  "--|--",
];

/** `count` pages of 2 to 13 lines from the pool, the same for the same seed. */
export function* pages(count: number, seed: number, pool: readonly string[] = POOL) {
  const next = random(seed);
  for (let i = 0; i < count; i++) {
    const length = 2 + Math.floor(next() * 12);
    const picked: string[] = [];
    for (let k = 0; k < length; k++) picked.push(pick(next, pool));
    yield picked.join("\n");
  }
}
