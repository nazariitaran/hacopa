/** Cases built to defeat the line locator; expected lines are written by hand (1-based). */
import { blocksOf, parsePage } from "../src/segments"

const cases: [string, string, (number | undefined)[]][] = [
  ["entity first", "one\n\n&copy; 2026 text\n\nthree", [1, 3, 5]],
  ["entity only", "one\n\n&copy;\n\nthree", [1, 3, 5]],
  ["escape first", "one\n\n\\*not em\\* tail\n\n- \\# item", [1, 3, 5]],
  ["repeated paragraphs", "same\n\nsame\n\nsame", [1, 3, 5]],
  ["text also in a definition line", "[foo]: /url\n\nfoo", [3]],
  ["text also in an earlier url", "[x](http://beta.example)\n\nbeta", [1, 3]],
  ["text also in earlier html comment", "<!--\nbeta\n-->\n\nbeta", [1, 5]],
  ["short repeated text in a paragraph", "a b\na c\n\na", [1, 4]],
  ["next paragraph is a prefix of an earlier line", "Alpha\nBeta gamma\n\nBeta", [1, 4]],
  ["table escaped pipe first", "| a \\| b | c |\n|---|---|\n| 1 | 2 |\n\nafter", [1, 5]],
  ["setext then rule", "Title\n---\n\n---\n\ntext", [1, 4, 6]],
  ["rule in quote and list", "> ---\n\n- ***\n\n___", [1, 3, 3, 5]],
  ["empty items", "-\n- a\n-\n", [1, 2, 3]],
  ["image only", "![](a.png)\n\n![](b.png)", [1, 3]],
  ["hard break then same text", "x  \ny\n\ny", [1, 4]],
  ["code span across lines", "a `b\nc` d\n\nd", [1, 4]],
  ["indented code after list", "- a\n\n      code in item\n\n    top code?\n", [1, 3, 5]],
  ["html block then text", "<div>\nx\n</div>\n\nx", [1, 5]],
  ["two-digit list", "9. a\n10. b\n11. c", [1, 2, 3]],
  ["nested item on marker line", "- - a\n  - b", [1, 1, 2]],
  ["heading closing hashes", "## a ##\n\n# a", [1, 3]],
  ["crlf", "a\r\n\r\nb\r\n", [1, 3]],
  ["tab indented", "-\ta\n\n\tb", [1, 3]],
  ["autolink first", "one\n\nhttps://x.example rest", [1, 3]],
  ["lazy quote", "> a\nb\n\nb", [1, 4]],
  ["duplicate items", "- x\n- x\n- x", [1, 2, 3]],
  ["numbers only", "1\n\n2\n\n1", [1, 3, 5]],
  ["ref link text in definition", "[the docs][d]\n\n[d]: /docs\n\ndocs", [1, 5]],
]

let ok = 0
for (const [title, source, expected] of cases) {
  const got = blocksOf(parsePage(source)).map((block) => (block.line === undefined ? undefined : block.line + 1))
  const same = JSON.stringify(got) === JSON.stringify(expected)
  if (same) ok++
  console.log(`${same ? "ok  " : "FAIL"} ${title.padEnd(48)} expected ${JSON.stringify(expected)} got ${JSON.stringify(got)}`)
}
console.log(`${ok}/${cases.length}`)
