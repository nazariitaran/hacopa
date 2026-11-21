# Markdown subset

Source: `src/` (scan, blocks, inline, segments). Rules are CommonMark 0.31.2 unless a line says otherwise. Each "in" item is checked by the spec runs (`results/spec.out`, `results/gfm-spec.out`) and the fuzz runs.

## In

### Blocks

| Construct | Example | Output |
|---|---|---|
| ATX heading | `## Plan *now*` | heading, level 2, styles kept |
| Setext heading | `Plan`, then `---` | heading, level 2 |
| Paragraph | lines joined, soft break = space | paragraph |
| Thematic break | `***`, `- - -` | hr |
| Fenced code | three or more backticks or tildes, with an info string | code: `lang` (first word), `info` (whole), `lines` |
| Indented code | four spaces or a tab | code, `fenced: false` |
| Block quote, lazy continuation | `> a`, then `b` | blocks with `quote` + 1 |
| Bullet and ordered lists, nested, tight or loose | `- a`, `  1. b` | item per entry, `depth`, `number` |
| GFM task item | `- [ ] t`, `- [x] t` | item with `checked`, `taskLine` (the line holding the box) |
| GFM table | `\| a \| b \|`, then `\|:-\|-:\|` | table: `align`, `header`, `rows`, `rowLines`; `\|` escaped in cells |
| Link reference definition | `[r]: /url "T"` | not shown; first definition wins, page-wide (across `:::` blocks) |
| `:::` container, `::widget` | `::: tabs`, `::items status=todo` | container and widget nodes, parsed in the same pass |
| Raw HTML block (types 1–7) | `<div>`, `<!-- c`, `<custom>` | html block, lines shown as plain text, never interpreted |
| Front matter | leading `---` … `---` | lines blanked, so line numbers stay page lines |

### Inline

| Construct | Example | Token |
|---|---|---|
| Backslash escape | `\*` | `*` |
| Entity, numeric reference | `&copy; &#35; &#x1F600;` | decoded (all 2,125 HTML5 names) |
| Code span | `` `a` `` | `code` |
| Emphasis, strong (delimiter rules) | `*a* **b** _c_` | `italic`, `bold`, nested in any order |
| GFM strikethrough | `~a~`, `~~a~~` | `strike` |
| Inline and reference links | `[t](u "T")`, `[t][r]`, `[t]` | `href`, `title` |
| Autolink | `<https://x.y>`, `<me@x.io>` | `href` (`mailto:` added for an address) |
| GFM bare URL / address (moved in, see below) | `https://x.y`, `www.x.y`, `me@x.io` | `href` (`http://` or `mailto:` added) |
| Image | `![alt *x*](p.png)` | one token: alt text, `image` = src (no picture) |
| Raw inline HTML | `<span>` | plain text, as written |
| Hard break, soft break | two spaces or `\` at line end; newline | `"\n"`; `" "` |

Page links are wiki links, `[[Page]]` or `[[Page|text]]`, on for pages (`wikiLinks`). The target is bounded to 1,024 characters. Links to URLs are standard markdown links.

## Out, and how it degrades

| Construct | What the page shows |
|---|---|
| Footnotes `[^1]` | text as written. Exception, as in CommonMark: a footnote whose body is one word (`[^1]: note`) is a valid link definition, so `[^1]` becomes a link to `note` |
| Math `$x$`, `$$` | text as written |
| Images as pictures | alt text (src when the alt is empty) |
| HTML rendering, GFM tag filter | raw HTML is plain text, so there is nothing to filter |
| Definition lists, attributes `{#id}`, emoji shortcodes | text as written |
| Setext heading made only of a table header line (`\| a \|` then `---`) | setext heading (setext is checked before tables) |

## Deviations from the specs (deliberate)

| Rule | Spec | Here | Why |
|---|---|---|---|
| Nesting | no limit | 100 quotes and list items on one line; the rest of the line is text, with a problem | bounded work and depth |
| `:::` depth | n/a | 32; deeper opens are text, with a problem | same |
| Parentheses in a link destination | spec allows a limit | 32 | keeps `[a](` repeated linear |
| `- [ ]` with nothing after the box | GFM: text | empty task | the app wants empty tasks (`emptyTasks`) |
| Start line of a paragraph or setext heading after link definitions | commonmark.js gives the definition's line | the line holding the text | a comment or edit targets the text |
| Newline inside raw inline HTML | kept | a space, in the segment model only | one-line segments |
| Emoji and other non-BMP symbols next to `*` or `_` | 0.31.2: category S counts as punctuation | follows the spec text; commonmark.js and micromark do not (they test one UTF-16 unit) | spec text |
| Escape sequences and control characters | kept | stripped from all output strings by a separate step (`clean` in `segments.ts`); the parser itself keeps them | terminal safety |

## Notes on cost

- **GFM bare URLs and addresses** (`https://`, `http://`, `ftp://`, `www.`, `a@b.co`). Agents write bare URLs often. Cost: about 120 lines (`autolinkLiterals`, `linkify`, `trimTrail` in `inline.ts`). They run on the finished inline tree, outside links, so `[https://x](u)` stays one link. Bare URLs follow GFM's rule: only at line start, after white space, or after `*`, `_`, `~`, `(`.
- **Lazy entity table**: loaded on the first named reference, which saves about 1.5 ms of CLI startup on pages without one.

## Candidates to move out (not done)

- **Raw HTML block types 6 and 7.** They exist so that HTML swallows the lines that follow it, `:::` lines included, as CommonMark requires (`<div>` then `::items` is HTML). Dropping them would remove an estimated 40 lines (not measured), but pages would then differ from every other CommonMark renderer.
- **Indented code.** It is a common accident in agent output (4 spaces of indent under prose). It is kept because nested list content depends on the same column rules.
