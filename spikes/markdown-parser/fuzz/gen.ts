/** Random pages for the line, toggle and directive checks: a pool of markdown fragments plus GFM tables and task lines. */
const POOL = [
  "alpha", "beta *em* gamma", "[a]: /x", "[b]: /y 'T'", "[a]: /z", "see [a] and [b][a]", "> quote", "> > deep", ">", "> - quoted item", "> - [ ] quoted task", "> ```", "> ::items",
  "- item", "- ", "-", "  - nested", "    - deeper", "1. one", "2. two", "1) paren", "+ plus", "- [ ] task", "  - [x] done", "    1. [ ] third", "[ ] loose box",
  "```", "```js", "````", "~~~", "  ```", "   ~~~", "    code", "\tcode", "      deep code",
  "| a | b |", "|---|---|", "| 1 | 2 |", "<div>", "</div>", "<!-- c", "-->", "<pre>", "</pre>", "<custom>", "<span>inline</span> tail",
  "# head", "## head *two*", "===", "---", "***", "", "", "", "", "   ", "  cont", "lazy", "text  ", "&copy; x", "\\* y", "![img](x.png)", "https://x.y z",
  "::items", "::items status=todo", "::: details x", "::: tabs", ":::", "  ::items", "   :::", "    ::items",
  "- [x] done ~~old~~", "  - [ ]", "* [X] caps", "> 1. [ ] q", "  [ ] after marker", "-\t[ ] tab", "| x |", "|:-:|", "a | b", "--|--",
]
export function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function* pages(count: number, seed = 20261121, pool = POOL): Generator<string> {
  const next = random(seed)
  for (let i = 0; i < count; i++) {
    const length = 2 + Math.floor(next() * 12)
    const picked: string[] = []
    for (let k = 0; k < length; k++) picked.push(pool[Math.floor(next() * pool.length)]!)
    yield picked.join("\n")
  }
}
