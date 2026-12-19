# hacopa Page Syntax

Pages and ticket descriptions use CommonMark 0.31.2 with GitHub Flavored Markdown tables, task
lists, strikethrough and bare URLs, plus hacopa's own `:::` and `::` blocks and `[[...]]` wiki
links. In a ticket description, checkboxes are read-only; in a page, ticking one rewrites only that
line.

## Markdown

Supported constructs:

- Headings (`#` to `######`, and setext `===` / `---`)
- Paragraphs, line breaks (trailing `\` or two spaces), thematic breaks (`---`, `***`)
- Emphasis (`*italic*`, `_italic_`), strong (`**bold**`), strikethrough (`~~strike~~`), inline code
- Block quotes (`> quote`), bullet lists (`-`, `*`, `+`), ordered lists (`1.`)
- Tables (`| a | b |` with a `|---|---|` divider; `\|` escapes a pipe inside a cell)
- Link references (`[label]: https://example.com`), inline links (`[text](url)`), autolinks, and
  bare URLs (`https://example.com`, `www.example.com`, `user@example.com`)
- Leading YAML front matter (`---` ... `---`); its lines are blanked so line numbers stay accurate

```markdown
# Release notes

See **bold**, *italic*, ~~old~~, `code`, and https://example.com.

> Quoted note.

| Item | Owner |
| :--- | :---: |
| CLI  | ada   |
```

### Shown as written

These constructs are not interpreted and show as plain text:

- Raw HTML blocks and inline HTML (`<div>`, `<span>`, comments)
- Images (`![alt](path.png)` shows the alt text, or the path if alt text is empty)
- Math (`$x$`, `$$`), footnotes (`[^1]`), definition lists, `{#id}` attributes, emoji shortcodes

## Checkboxes

Checkboxes are GFM task list items (`- [ ]` and `- [x]`). An empty task (`- [ ]` with no text after
the box) is allowed. In the TUI page reader, `enter` or a click ticks a checkbox and saves only that
line; in a ticket description, checkboxes are read-only.

```markdown
- [x] Write the migration
- [ ] Run the test suite
- [ ]
```

## Code fences

Fenced code uses three or more backticks or tildes; indented code uses four spaces or a tab.

In the TUI, fenced code in JavaScript, TypeScript, TSX, Zig, markdown, Shell, Python, JSON, CSS,
HTML, XML, C#, Java, Lua, PHP, SQL, Rust, YAML, Dockerfiles and unified diffs is syntax highlighted.
Recognised fence names (any case): `js`, `jsx`, `mjs`, `cjs`, `javascript`, `ts`, `mts`, `cts`,
`typescript`, `tsx`, `zig`, `md`, `markdown`, `sh`, `bash`, `zsh`, `shell`, `python`, `py`, `json`,
`jsonc`, `css`, `html`, `htm`, `xml`, `svg`, `c#`, `cs`, `csharp`, `java`, `lua`, `php`, `sql`,
`rust`, `rs`, `yaml`, `yml`, `dockerfile`, `docker`, `containerfile`, `diff`, `patch`. A diff colours
added and removed lines, hunk headers and file headers. Any other language, an unnamed fence, or
indented code shows plain. The CLI prints page bodies as written.

~~~markdown
```ts
const ready = true;
```
~~~

## Diagrams

In the TUI, a `mermaid` fence (any case) holding a flowchart, a state diagram, a C4 diagram, a
sequence diagram, an entity relationship diagram or a mind map is drawn as a diagram, top to bottom
whatever direction it names. A fence of any other Mermaid kind shows as code. `page check` reports a line of
a drawn kind that hacopa does not read (`diagram-syntax`) and a diagram over a limit
(`diagram-too-large`); the TUI lists such lines under the diagram too. A fence with nothing to draw
shows as code. Valid Mermaid that is read but not drawn, such as a state note, is shown as a note
under the diagram, not a problem.

What each kind reads:

- Flowchart (`flowchart` or `graph`, and a direction): nodes in any bracket shape (`A[text]`,
  `A(text)`, `A{text}`, `A([text])`, `A[(text)]`, `A((text))` and the rest), links `-->`, `---`,
  `-.->`, `==>` and their longer forms with text inside the link or between pipes, chains
  (`A --> B --> C`), `&` lists, `subgraph` ... `end`, and `direction`. `classDef`, `class`,
  `style`, `linkStyle` and `click` lines are skipped.
- State diagram (`stateDiagram` or `stateDiagram-v2`): `[*]` start and end, transitions
  (`A --> B: event`), `state "Label" as id`, composite states (`state id {` ... `}`),
  `<<choice>>`, `<<fork>>` and `<<join>>`, descriptions (`id: text`), and `direction`. Notes and
  `--` regions are read but not drawn; `classDef`, `class` and `style` lines are skipped.
- C4 (`C4Context`, `C4Container`, `C4Component`, `C4Dynamic` or `C4Deployment`): `Person`,
  `System`, `Container` and `Component` with their `Db`, `Queue` and `_Ext` forms, boundaries
  (`Boundary`, `Enterprise_Boundary`, `System_Boundary`, `Container_Boundary`, `Deployment_Node`,
  `Node`) opened with `{` and closed with `}`, relationships (`Rel`, `BiRel`, `Rel_U`, `Rel_D`,
  `Rel_L`, `Rel_R` and their long forms, `Rel_Back`, `RelIndex`), and `title`. `Update...`,
  `Add...Tag` and `Lay_...` calls are skipped.
- Sequence diagram (`sequenceDiagram`): `participant` and `actor` (with `as` and `create`),
  messages with every arrow (`->`, `-->`, `->>`, `-->>`, `<<->>`, `-x`, `-)` and the rest) and
  `+`/`-` activation, `activate` and `deactivate`, `Note left of|right of|over A[, B]: text`,
  `loop`, `alt`/`else`, `opt`, `par`/`and`, `critical`/`option`, `break` and `rect` blocks closed
  with `end`, `autonumber` and `title`. `box` is read but not drawn; `destroy`, `link`, `links`,
  `properties` and `details` lines are skipped.
- ER diagram (`erDiagram`): entities by name (letters of any script, digits, `-` and `_`) or quoted,
  with an alias (`p[Person]`, `p["Person"]`) where an entity is declared alone or with a block;
  attribute blocks (`CUSTOMER {` ... `}`, one `type name` a line, the type with `[]`, `()` or a
  closing `?`, the name with a leading `*`, then `PK`, `FK` and `UK` keys separated by commas and a
  quoted comment); relationships `A ||--o{ B : label` with the ends `|o`, `||`, `}o`, `}|` and their
  mirrors on either side, `--` or `..`, and a one-word or quoted label (`""` for none), or in words
  (`CAR 1 to zero or more DRIVER : allows`, with `only one`, `1`, `zero or one`, `one or zero`,
  `zero or more`, `zero or many`, `many(0)`, `0+`, `one or more`, `one or many`, `many(1)` and `1+`,
  joined by `to` or `optionally to`); and `direction`. A relationship of an entity to itself is read
  but not drawn; `style`, `classDef` and `class` lines and `:::class` suffixes are skipped. A title
  comes from front matter.
- Mind map (`mindmap`): one node a line, under the nearest line above it that is indented less (a
  tab counts as one space); the first node is the root, and a second node indented no deeper than
  it is a problem. Nodes are plain text or `id[text]`, `id(text)`, `id((text))`, `id))text((`,
  `id)text(` and `id{{text}}`, the text in a shape plain or quoted. A markdown string
  (`` "`text`" ``), alone or in a shape, is drawn plain and can run over several lines.
  `::icon(...)` and `:::class`, on a node's line or the line after it, are read but not drawn. A
  title comes from front matter.

Every kind reads `%%` comments, front matter with a `title`, and `accTitle` and `accDescr` lines. A
diagram holds at most 40,000 characters, 120 nodes, states, elements or entities, 200 edges,
transitions or relationships, 40 subgraphs, composite states or boundaries, 40 participants,
1,000 sequence messages, notes and block lines, and 300 mind map nodes. A diagram within those that is still too large once
laid out is not drawn, and `page check` does not report it.

~~~markdown
```mermaid
flowchart TD
  A[Write] --> B{Review}
  B -->|approved| C([Merge])
  B -->|changes| A
```
~~~

An ER diagram draws each entity with its attributes under a divider and marks each relationship's
cardinality where it meets a box: a bar for one, `○` for zero, and a crow's foot for many.

~~~markdown
```mermaid
erDiagram
  CUSTOMER ||--o{ ORDER : places
  CUSTOMER {
    uuid id PK
    string email UK "login name"
  }
  ORDER {
    uuid id PK
    uuid customer_id FK
  }
```
~~~

A mind map draws its root in the middle and its branches to the right and left of it, each in a
colour of its own. A square is a box with square corners, a rounded node and plain text one with
round corners, a circle has `(` and `)` sides, a hexagon `<` and `>`, a bang a double border and a
cloud a dashed one. In the full-screen view a node can be collapsed, showing how many nodes it
hides, and expanded again.

~~~markdown
```mermaid
mindmap
  root((Launch))
    Catalogue
      Search
      Reviews
    Payments[Payments]
      Refunds
```
~~~

## Wiki links

Links to pages and tickets use `[[...]]`:

- Page link: `[[Setup]]` or `[[guides/Install|the install guide]]`. The target is the page's path,
  its folders then its name, matched ignoring case; a top-level page's path is its name. A page in
  a folder is never found by its name alone: `[[Install]]` does not find `guides/Install`.
- Ticket link: `[[#12]]` or `[[#12|the parser fix]]` (leading zeros allowed, e.g. `[[#012]]` is 12)
- Without custom text, a ticket link shows `#12` followed by the ticket's current title.
- A bare `#12` stays plain text. A standard markdown link `[text](Name)` is a URL link, never a
  page link.
- Renaming or moving a page or a folder does not rewrite links; links to the old path point nowhere
  until edited.

```markdown
Read [[Setup]] or [[guides/Install|the install guide]], and check [[#12]] or [[#12|the release ticket]].
```

## Blocks

Container blocks open with `::: <name>` and close with a bare `:::`. One-line blocks start with
`::<name>`. On the opening line, `key=value` pairs are attributes (quote values with spaces, as in
`assignee="Ada L"`), and the remaining words are the block's title.

Block lines count at an indent of 0 to 3 spaces outside code and raw HTML; inside a block quote
they are plain text.

### `::: tabs` and `::: tab`

`tabs` holds only `tab` blocks, and `tab` stands only inside `tabs`. Neither takes attributes.

```markdown
::: tabs
::: tab Overview
Summary text.
:::
::: tab Checklist
- [ ] Verify release
:::
:::
```

### `::: details`

An expander, closed by default. Attributes:

- `open`: `yes|no` (`no` by default)

```markdown
::: details Why this matters open=yes
Hidden details shown when expanded.
:::
```

### `::: callout`

A highlighted note box. Attributes:

- `tone`: `note|tip|warning|danger` (`note` by default)

```markdown
::: callout tone=warning Freeze
Only release blockers land after Friday.
:::
```

### `::: columns` and `::: column`

Side-by-side columns. `columns` holds only `column` blocks, and `column` stands only inside
`columns`. Neither takes attributes.

```markdown
::: columns
::: column
Left column.
:::
::: column
Right column.
:::
:::
```

### `::ticket-list`

A compact list of matching tickets. In the TUI, `enter` or a click opens a ticket's detail.
Attributes:

- `status`: `<s>` (a status name in the project, matched ignoring case)
- `category`: `backlog|unstarted|started|complete`
- `tag`: `<t>`
- `assignee`: `<a>`
- `milestone`: `<m>` (a milestone name in the project, matched ignoring case)
- `limit`: `<n>` (a positive whole number)

```markdown
::ticket-list status="In progress" category=started tag=cli assignee="Ada L" milestone=Beta limit=5
```

### `::ticket-table`

A table of matching tickets. In the TUI, `o` cycles the sort column, `shift+o` reverses it, and
`enter` or a click opens a ticket's detail. Attributes:

- `status`: `<s>` (a status name in the project, matched ignoring case)
- `category`: `backlog|unstarted|started|complete`
- `tag`: `<t>`
- `assignee`: `<a>`
- `milestone`: `<m>` (a milestone name in the project, matched ignoring case)
- `columns`: `id,title,status,milestone,tags,assignee,updated` (comma-separated list of distinct
  column names)
- `sort`: `<column>` (`id`, `title`, `status`, `milestone`, `tags`, `assignee` or `updated`;
  `status` and `milestone` sort in the project's order, and a ticket with no milestone comes last)
- `desc`: `yes|no`
- `limit`: `<n>` (a positive whole number)

```markdown
::ticket-table category=unstarted columns=id,title,status,milestone,tags,assignee,updated sort=status desc=yes limit=10
```

### `::progress`

A progress bar counting matching tickets in a `complete` status. Attributes:

- `status`: `<s>` (a status name in the project, matched ignoring case)
- `category`: `backlog|unstarted|started|complete`
- `tag`: `<t>`
- `assignee`: `<a>`
- `milestone`: `<m>` (a milestone name in the project, matched ignoring case)

```markdown
::progress category=started tag=docs milestone=Beta
```

### `::plan`

A plan's dependency graph, drawn to fit the page's width; a plan wider than the page is cut at the
right edge. In the TUI, `enter` or a click on the plan's name opens the plan view. Attributes:

- `name`: `<plan>` (required; a plan name in the project, matched ignoring case)

```markdown
::plan name=Release
```

## Nesting limits

- Block quotes and list items nest up to 100 levels on one line; deeper prefixes show as text.
- `:::` blocks nest up to 32 levels; deeper opens show as text.
- Parentheses in a link destination nest up to 32 levels.

## Checker rules

`hacopa page check [<name> | --body -]` reports every problem with its 1-based line, rule and
message:

| Rule | Meaning |
| --- | --- |
| `unknown-block` | A `::: name` or `::name` block whose name is not one of the blocks above |
| `stray-close` | A bare `:::` with no open block |
| `unclosed-block` | A `:::` block still open at the end of the page |
| `unclosed-fence` | A code fence still open at the end of the page |
| `unclosed-html` | A raw HTML comment or block still open at the end of the page |
| `too-deep` | Quotes/lists nested past 100 levels, or `:::` blocks nested past 32 levels |
| `unknown-attribute` | A `key=value` attribute that the block does not accept |
| `bad-value` | An attribute value that the block does not allow |
| `missing-attribute` | A block without an attribute it requires, such as `::plan` without `name` |
| `misplaced-block` | A block or markdown inside a container that does not hold it, or outside its required parent |
| `diagram-syntax` | A line of a drawn `mermaid` diagram that hacopa does not read |
| `diagram-too-large` | A `mermaid` diagram over a limit in "Diagrams" |
| `unknown-status` | A `status` attribute naming a status the project does not have |
| `unknown-milestone` | A `milestone` attribute naming a milestone the project does not have |
| `unknown-plan` | A `::plan` block naming a plan the project does not have |
| `unknown-page` | A `[[path]]` wiki link where the project has no page |
| `unknown-ticket` | A `[[#id]]` wiki link naming a ticket the project does not have |

### Examples of mistakes

Mistake (`unknown-block`):

```markdown
::graph Release
```

Mistake (`stray-close`):

```markdown
:::
```

Mistake (`unclosed-block`):

```markdown
::: callout
Missing close.
```

Mistake (`unclosed-fence`):

~~~markdown
```ts
const x = 1;
~~~

Mistake (`unclosed-html`):

```markdown
<!-- unclosed comment
```

Mistake (`too-deep`):

```markdown
> > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > > deep
```

Mistake (`unknown-attribute`):

```markdown
::: callout size=big Title
:::
```

Mistake (`bad-value`):

```markdown
::: callout tone=loud
:::
```

Mistake (`missing-attribute`):

```markdown
::plan Release
```

Mistake (`misplaced-block`):

```markdown
::: tab Outside
:::
```

Mistake (`diagram-syntax`):

~~~markdown
```mermaid
flowchart TD
  A ?? B
```
~~~

Mistake (`diagram-too-large`):

~~~markdown
```mermaid
flowchart TD
  a & b & c & d & e & f & g & h & i & j & k & l & m & n & o --> p & q & r & s & t & u & v & w & x & y & z & A & B & C
```
~~~

Mistake (`unknown-status`):

```markdown
::ticket-list status="No such status"
```

Mistake (`unknown-milestone`):

```markdown
::progress milestone="No such milestone"
```

Mistake (`unknown-plan`):

```markdown
::plan name="No such plan"
```

Mistake (`unknown-page`):

```markdown
See [[No such page]].
```

Mistake (`unknown-ticket`):

```markdown
See [[#9999]].
```
