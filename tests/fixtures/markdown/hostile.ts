// Hostile inputs: malformed, huge, deeply nested and slow-to-parse shapes. Each must parse, in a
// process of its own, without a hang or a throw.
const ESC = "\u001b";
export const HOSTILE: readonly (readonly [title: string, source: string])[] = [
  ["empty", ""],
  ["only newlines", "\n\n\n"],
  ["only front matter", "---\nkind: rich\n---"],
  ["unclosed front matter", "---\nkind: rich\n# h\n"],
  ["unclosed fence", "```js\ncode\nmore"],
  ["unclosed tilde fence", "~~~\ncode"],
  ["only directives", ":::\n:::\n::: tabs\n::: tab\n:::\n"],
  ["10k unclosed containers", "::: details x\n".repeat(10_000)],
  ["10k closes", ":::\n".repeat(10_000)],
  ["quote depth 100k", `${">".repeat(100_000)} x`],
  ["list depth 3000", Array.from({ length: 3000 }, (_, i) => `${" ".repeat(i * 2)}- x`).join("\n")],
  ["emphasis depth 100k", `${"*".repeat(100_000)}x${"*".repeat(100_000)}`],
  ["100k [", "[".repeat(100_000)],
  ["link nest 10k", `${"[".repeat(10_000)}x${"](u)".repeat(10_000)}`],
  ["1 MB line, one word", "a".repeat(1 << 20)],
  ["1 MB line, words", "word ".repeat((1 << 20) / 5)],
  ["1 MB line of *a", "*a ".repeat((1 << 20) / 3)],
  ["1 MB of `a", "`a".repeat(1 << 19)],
  ["1 MB of &amp;", "&amp; ".repeat((1 << 20) / 6)],
  ["100k paragraphs of &copy;", "&copy;\n\n".repeat(100_000)],
  ["100k empty tasks", "- [ ]\n".repeat(100_000)],
  ["50k task lines in indented code", `para\n\n${"    - [ ] x\n".repeat(50_000)}\n- [ ] real`],
  ["20k tables", "| a |\n|---|\n| b |\n\n".repeat(20_000)],
  [
    "20k link definitions",
    Array.from({ length: 20_000 }, (_, i) => `[r${i}]: /u${i}`).join("\n") +
      "\n\n[x][r19999]\n::ticket-list\n[y][r1]",
  ],
  ["3000 lines of 6000 spaces then - x", `${" ".repeat(6000)}- x\n`.repeat(3000)],
  ["1 MB of spaces then ```", `${" ".repeat(1 << 20)}\`\`\`\n::ticket-list`],
  ["1 MB of '> '", "> ".repeat(1 << 19)],
  ["rule, then 1 MB of '- ' ending in x", `para\n\n---\n\n***\n${"- ".repeat(1 << 19)}x\n\n---`],
  [
    "1 MB directive headers",
    "::ticket-list " +
      "a=b c ".repeat((1 << 20) / 6) +
      "\n::: callout " +
      "x".repeat(1 << 20) +
      "\n",
  ],
  ["1 MB of ESC ]", "\u001b]".repeat(1 << 19)],
  ["1 MB of ESC [", "\u001b[".repeat(1 << 19)],
  ["100k '- [ ] ' on one line", "- [ ] ".repeat(100_000)],
  ["null bytes", "a\0b\n\n# h\0\n\n```\n\0\n```\n::ticket-list \0\n- [ ] \0"],
  ["all C0 and C1", Array.from({ length: 160 }, (_, i) => String.fromCharCode(i)).join("x")],
  [
    "ansi everywhere",
    `# ${ESC}[1mh\n\n${ESC}[31mred${ESC}[0m **${ESC}[1mb** \`${ESC}[5mc\` [t](<u${ESC}[0m> "x${ESC}[7m")\n\n\`\`\`${ESC}[1mjs\n${ESC}[2J\n\`\`\`\n\n::: callout ${ESC}[31m t=${ESC}[0m\n| ${ESC}[1m |\n|---|\n:::\n- [ ] ${ESC}]0;title\u0007 x`,
  ],
  ["lone surrogates", "a\ud800b \udc00 c\n\n- [ ] \ud83d"],
  ["bom + crlf", "﻿---\r\nkind: rich\r\n---\r\n# h\r\n\r\n- [ ] t\r\n"],
  ["bidi and zero width", "‮abc‬ ​‍⁦x⁩"],
  // --- one megabyte single lines of each inline opener, and known slow shapes
  ["1 MB of [", "[".repeat(1 << 20)],
  ["1 MB of <a", "<a".repeat(1 << 19)],
  ["1 MB of *a (no spaces)", "*a".repeat(1 << 19)],
  ["1 MB of _a_ ", "_a_ ".repeat(1 << 18)],
  ["1 MB of **", "*".repeat(1 << 20)],
  ["1 MB of `", "`".repeat(1 << 20)],
  ["1 MB of ![", "![".repeat(1 << 19)],
  ["1 MB of [a](", "[a](".repeat(1 << 18)],
  ["1 MB of \\", "\\".repeat(1 << 20)],
  ["1 MB of ~~a", "~~a".repeat((1 << 20) / 3)],
  ["1 MB of <", "<".repeat(1 << 20)],
  ["1 MB of <!--", "<!--".repeat(1 << 18)],
  ["1 MB of &", "&".repeat(1 << 20)],
  ["1 MB of |", "|".repeat(1 << 20)],
  ["1 MB table row", `| a |\n|---|\n${"| b ".repeat(1 << 18)}`],
  ["1 MB of 'a@'", "a@".repeat(1 << 19)],
  ["1 MB of 'http://'", "http://".repeat((1 << 20) / 7)],
  ["1 MB of 'www.'", "www.".repeat(1 << 18)],
  ["1 MB of '[a]: '", "[a]: ".repeat((1 << 20) / 5)],
  ["1 MB of '- '", "- ".repeat(1 << 19)],
  ["1 MB of '1. '", "1. ".repeat((1 << 20) / 3)],
  ["1 MB of '# '", "# ".repeat(1 << 19)],
  ["1 MB of tabs", "\t".repeat(1 << 20)],
  ["1 MB of spaces + x", `${" ".repeat(1 << 20)}x`],
  ["100k lines of '> - '", "> - \n".repeat(100_000)],
  ["50k nested '- ' on one line", `${"- ".repeat(50_000)}x`],
  ["50k lazy quote lines", `> a\n${"b\n".repeat(50_000)}`],
  ["quote depth 5000", `${"> ".repeat(5000)}x`],
  ["emphasis depth 5000", `${"*".repeat(5000)}x${"*".repeat(5000)}`],
  ["20k '*a **b '", "*a **b ".repeat(20_000)],
  ["20k '[a](b' pairs unclosed", "[a](b ".repeat(20_000)],
  [
    "20k backtick runs of rising length",
    Array.from({ length: 1400 }, (_, i) => `${"`".repeat(i + 1)}a`).join(" "),
  ],
  ["100k '_' between words", "a_".repeat(100_000)],
  ["html block 1 MB unclosed", `<div ${"a ".repeat(1 << 19)}`],
  ["html attrs 100k", `<a ${"b=c ".repeat(100_000)}`],
  ["setext 20k lines", `${"a\n".repeat(20_000)}===\n`],
  ["20k lines para then ===", `${(`${"word ".repeat(10)}\n`).repeat(20_000)}===`],
  ["100k hard-broken lines (legitimate)", `${"word word  \n".repeat(100_000)}end`],
  ["hard break, then 100k lines of tab + 2 spaces", `x  \n${"\t  \n".repeat(100_000)}y`],
  ["hard break, then 100k lines of nbsp + 2 spaces", `x  \n${"\u00a0  \n".repeat(100_000)}y`],
  ["quoted hard break, then 100k '>' + tab lines", `> x  \n${">\t  \n".repeat(100_000)}> y`],
  ["list item, then 100k indented whitespace lines", `- x  \n${"  \t  \n".repeat(100_000)}  y`],
  ["100k lines of form feed + 2 spaces after text", `x  \n${"\f  \n".repeat(100_000)}y`],
  ["1 MB of '[a](' with spaces between", "[a](   ".repeat((1 << 20) / 7)],
  [
    "5k definitions and 20k paragraphs using them",
    Array.from({ length: 5_000 }, (_, i) => `[r${i}]: /u${i}`).join("\n") +
      "\n\n" +
      "see [r1] and [x][r4999] here\n\n".repeat(20_000),
  ],
  [
    "5k definitions and 50k plain paragraphs",
    Array.from({ length: 5_000 }, (_, i) => `[r${i}]: /u${i}`).join("\n") +
      "\n\n" +
      "plain words here\n\n".repeat(50_000),
  ],
  [
    "5k definitions, one paragraph of 20k [x]",
    Array.from({ length: 5_000 }, (_, i) => `[r${i}]: /u${i}`).join("\n") +
      "\n\n" +
      "[x] ".repeat(20_000),
  ],
  ["table 5k cols", `|${"a|".repeat(5000)}\n|${"-|".repeat(5000)}\n|${"b|".repeat(5000)}`],
  // Deep list and quote nesting, link and bracket chains, long runs.
  ["inline: 1 MB of spaces inside a line before a soft break", `x${" ".repeat(1 << 20)}y\nz`],
  ["ATX heading: 1 MB of spaces inside the text", `# a${" ".repeat(1 << 20)}b`],
  ["ATX heading: ' #' x 256k", `# a${" #".repeat(1 << 18)} b`],
  ["inline: ' <!--' x 256k", `a${" <!--".repeat(1 << 18)}`],
  ["inline: ' <?' x 512k", `a${" <?".repeat(1 << 19)}`],
  ["inline: ' <!A' x 256k", `a${" <!A".repeat(1 << 18)}`],
  ["inline: ' <![CDATA[' x 64k", `a${" <![CDATA[".repeat(1 << 16)}`],
  ["inline: '<a b=\"' x 128k", `a ${'<a b="'.repeat(1 << 17)}`],
  ["fence: 1 MB of ` then x", `${"`".repeat(1 << 20)}x`],
  ["fence: '```' + 1 MB of '`a'", `\`\`\`${"`a".repeat(1 << 19)}`],
  ["table delimiter: '|' + '- ' x 256k", `a\n|${"- ".repeat(1 << 18)}x`],
  [
    "table: header and 100k-cell rows x 10",
    "|" +
      "a|".repeat(1000) +
      "\n|" +
      "-|".repeat(1000) +
      "\n" +
      `|${"b|".repeat(100_000)}\n`.repeat(10),
  ],
  ["link dest: '[a](' + 1 MB of '('", `[a](${"(".repeat(1 << 20)}`],
  [
    "link dest: '](' + 'x' x 30 repeated",
    `[${"a](xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx".repeat(1 << 15)}`,
  ],
  ["link title: '[a](b \"' x 128k", '[a](b "'.repeat(1 << 17)],
  ["ref def: '[a]: <' x 200k lines", "[a]: <\n".repeat(200_000)],
  ["ref label: '[' + 999 chars + ']:' x 1k", `[${"a".repeat(999)}]: /u\n`.repeat(1000)],
  [
    "list depth 3000, tab indented",
    Array.from({ length: 3000 }, (_, i) => `${"\t".repeat(i)}- x`).join("\n"),
  ],
  [
    "quote depth 3000 over 3000 lines",
    Array.from({ length: 3000 }, (_, i) => `${"> ".repeat(i)}x`).join("\n"),
  ],
  [
    "mixed '> - ' depth 2000 on 2000 lines",
    Array.from({ length: 2000 }, (_, i) => `${"> - ".repeat(i)}x`).join("\n"),
  ],
  [
    "blocks: 50k nested opens then 50k closes",
    "::: details x\n".repeat(50_000) + ":::\n".repeat(50_000),
  ],
  ["blocks: '::ticket-list' x 200k", "::ticket-list\n".repeat(200_000)],
  ["blocks: 100k fences each holding ':::'", "```\n:::\n```\n".repeat(100_000)],
];
