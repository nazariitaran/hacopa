# hacopa: pages, folders and comments

The core (`hacopa skill show`) holds what this topic builds on: addressing, etags, the Inbox,
search and errors.

## Pages and folders

A page is `{id, name, folder, body, created, updated, etag, archived}`, unique ignoring case; `folder` is a
path (`guides/setup`) or `null` at top level (`--folder ""`); `body` is `null` when empty and
omitted in `page list` (read it with `page show`). `page show` adds `openThreads`, how many open comment
threads the page has (a `threads   N open` line above the body in text output, when there are any):
answers to a page often sit there, so read them with `page-comment list --page <path>`. `--body -` reads stdin; `page update` replaces
the body. Writes and renames change `etag` (moves do not). A `[[...]]` page link names the page's
path ignoring case (`[[guides/setup/Next]]`; a top-level page's path is its name), never a name
alone; renaming or moving a page or folder leaves links to the old path pointing nowhere (`page
check` finds them and names the path of a page with the link's last name). Lists are in tree
order; `page-folder delete` removes everything inside. Run `hacopa syntax` (no project; `--json` gives `{text}`) for markdown, `[[...]]`
links and `:::`/`::` blocks; fences in JavaScript, TypeScript, TSX, Zig, markdown, Shell, Python,
JSON, CSS, HTML, XML, C#, Java, Lua, PHP, SQL, Rust, YAML, Dockerfiles and unified diffs highlight in the TUI, others show plain (CLI prints
bodies as written). Mermaid flowchart, state, C4, sequence, ER and mind map fences are drawn in the TUI and checked by `page check`. `page check` checks `--body -`, `<ref>` or all pages; problems fail with `validation`, rule `page-problems`, `details.problems` (`[{page, line, rule, message}]`, `page` `null` on stdin). `page export <ref> [--output <path>]` exports a page to portable GFM, transforming `:::` blocks, evaluating `::` blocks (`::plan` becomes a Mermaid `flowchart LR`) and resolving `[[...]]` links (`--json` returns `{id, name, folder, markdown}` plus `path` with `--output`).

```sh
hacopa page-folder create guides/setup --json
printf 'See [[Missing]].\n' | hacopa page check --body - --json  # exits 1, code: validation, rule: page-problems
printf '```mermaid\nflowchart TD\n  A --> B\n```\n' | hacopa page check --body - --json
printf '```mermaid\nflowchart TD\n  A ?? B\n```\n' | hacopa page check --body - --json  # exits 1, code: validation, rule: page-problems
printf '# Install\n\nSee [[guides/setup/Next]].\n' | hacopa page create Install --folder guides --body - --json
hacopa page show guides/install --lines 3 --json
hacopa page list --folder guides --json
hacopa page check guides/install --json  # exits 1, code: validation, rule: page-problems
hacopa page show Install --json  # exits 1, code: not-found
hacopa page create Next --folder guides/setup --json
hacopa page check --json
printf 'See [[Next]].\n' | hacopa page check --body - --json  # exits 1, code: validation, rule: page-problems
etag=$(hacopa page show guides/install --json | jq -r .etag)
printf '# Install\n\nSee [[guides/setup/Next]] and run it.\n' | hacopa page update 1 --body - --if-match "$etag" --json
hacopa page export guides/install --json
hacopa page rename 1 Setup --json
hacopa page move 1 --folder guides/setup --json
hacopa syntax --json
hacopa page-folder rename 2 linux --json
hacopa page-folder move 1 --folder guides/linux --json  # exits 1, code: validation, rule: folder-cycle
hacopa page-folder move 2 --folder "" --json
hacopa page-folder list --json
hacopa page delete 1 --json
hacopa page-folder delete 2 --json
```

## Comments

Pages carry resolvable threads anchored to a quote; tickets carry a plain list of comments (see the
core). A thread is `{id, pageId, resolved, anchors, comments, created, updated}` (`page-comment list` and
`page-comment show` add `pageName`), an anchor `{segmentKey, start, end, quote, prefix, suffix,
detached}`, a comment `{id, threadId, author, body, created}`. `page-comment show`, `reply`, `resolve`,
`reopen` and `delete` take the thread's `id`, never a `comments[].id`; thread, thread comment and
ticket comment ids are three separate sequences. `page-comment create` and `reply` return the whole
thread, and `delete` returns `{deleted}`. `--body -` reads stdin (kept as written, final newline
included) and `--body <text>` takes the text; a blank body is `validation`, rule `comment-body`.
`--author` defaults to user setting `name` (`settings set name <x> --scope user`); with neither, or
`--author ""`, it is `null`. `--inbox` flags the comment for the user (see "The Inbox" in the core).

`--quote` matches the drawn text, what the reader shows: no markdown marks (`**config**` is
`config`, `[[Setup]]` is `Setup`), a soft line break as one space, a hard one as a newline, case and
spaces exact. It stays within one block: a heading, a paragraph, a list item, a table cell or a code
line. Quote enough words to be unique. Failures are `validation` with these rules:

- `quote-ambiguous`: it appears more than once; `details.occurrences` lists
  `[{occurrence, line, prefix, quote, suffix}]` (`line` is where the block starts); pass
  `--occurrence <n>`, counted from 1.
- `quote-occurrence`: `--occurrence` is past `details.count`.
- `quote-not-found`: no match; `details.hint`, when there, is the drawn text to quote instead.
- `quote-cross-block`: the quote runs over two blocks; quote less.
- `comment-quote`: the quote is empty.

```sh
printf '# Guide\n\nCheck the **config** file, then check the config again.\n\n- Run [[Setup]]\n- Restart\n' | hacopa page create Guide --body - --json
hacopa page-comment create Guide --quote "config" --body "Which file?" --json  # exits 1, code: validation, rule: quote-ambiguous
hacopa page-comment create Guide --quote "config" --occurrence 3 --body "Which file?" --json  # exits 1, code: validation, rule: quote-occurrence
hacopa page-comment create Guide --quote "**config**" --body "Which file?" --json  # exits 1, code: validation, rule: quote-not-found
hacopa page-comment create Guide --quote "again. Run Setup" --body "Which file?" --json  # exits 1, code: validation, rule: quote-cross-block
hacopa page-comment create Guide --quote "config" --occurrence 1 --body "Which file?" --author ada --json
printf 'Say where `Setup` puts it.\n' | hacopa page-comment create Guide --quote "Run Setup" --body - --json
printf 'It is `~/.config/app.toml`.\n' | hacopa page-comment reply 1 --body - --json
hacopa page-comment resolve 1 --json
hacopa page-comment list --json
hacopa page-comment list --page Guide --status all --json
hacopa page-comment reopen 1 --json
hacopa page show Guide --json | jq .openThreads
printf 'Is `~/.config/app.toml` the only place it reads?\n' | hacopa page-comment reply 1 --body - --author Claude --inbox --json
```

`page-comment list` shows open threads unless `--status resolved` or `all`; with `--page` they come in
page order, detached last, otherwise the most recently updated first. A reply does not reopen a
resolved thread, and resolving twice changes nothing. A reply cannot be edited or deleted on its
own; `page-comment delete` removes the thread with its replies, and deleting a page removes its threads.

Every page write (`page update`, or an edit in the TUI) re-anchors the page's threads without
changing their `updated`. An anchor stays where it was if its quote is still there, else moves to
another place with the same text anywhere on the page, preferring the same surrounding words. Only
when the text is gone from the page is it `detached: true` (`detached` in text output), keeping its
quote but stale offsets; it attaches again if the text comes back. After an edit, check the
threads: read each detached one and reply, resolve or delete it. A thread made in the TUI over
several blocks has one anchor per block and is detached when all of them are.

```sh
etag=$(hacopa page show Guide --json | jq -r .etag)
printf '# Guide\n\nFirst, check the **config** file.\n\n- Restart\n' | hacopa page update 3 --body - --if-match "$etag" --json
hacopa page-comment list --page Guide --json | jq '[.[] | select(all(.anchors[]; .detached)) | .id]'
hacopa page-comment delete 2 --json
hacopa page-comment show 2 --json  # exits 1, code: not-found
```

## Archiving

`page archive <id>` archives a page alone. `page-folder archive <id>` archives a folder with every folder
and page below it, and `page-folder unarchive <id>` brings them all back; both return `{folder, folders,
pages}`, the folder and the paths and names that went with it. Pages and folders carry `archived`.
An archived page or folder can be read (`show`, `export`, `open`, `page check <ref>`, `page-comment list
--page`, `page-comment show`) and deleted, and nothing else: an edit, rename or move, a create or move into
an archived folder, and any comment write on an archived page are `archived`. A page unarchived alone
out of an archived folder moves to the top level (`folder: null`). A folder in an archived folder
comes back only with that folder: unarchiving it alone is `archived`, with `details.path` naming the
folder. `page list`, `page-folder list`, `page check` over every page and `page-comment list` leave archived
pages and folders, and their threads, out unless `--include-archived`; `page-folder list` then counts
only live pages. An archived page or folder keeps its name, so a new one with it is `name-taken`
with `details.archived: true`. Links to an archived page still resolve. Archiving changes no `etag`
or `updated`.

```sh
hacopa page-folder create archive/2025 --json
printf '# Retro\n\nShip smaller.\n' | hacopa page create Retro --folder archive/2025 --body - --json
hacopa page-comment create archive/2025/Retro --quote "Ship smaller." --body "Agreed" --json
hacopa page-folder archive 3 --json
hacopa page list --json
hacopa page list --include-archived --json
hacopa page-folder list --include-archived --json
hacopa page show archive/2025/Retro --json
hacopa page-comment list --include-archived --json
hacopa page-comment reply 3 --body "One more" --json  # exits 1, code: archived
hacopa page update 4 --body "Rewritten" --json  # exits 1, code: archived
hacopa page create retro --json  # exits 1, code: name-taken
hacopa page unarchive 4 --json | jq .folder
hacopa page-folder unarchive 3 --json
hacopa page archive 4 --json
hacopa page check --include-archived --json
hacopa page-folder delete 3 --json
```

## Handing the user a page

`page open` hands the user a view as `ticket open` does (see the core); a page's name there is its
path.

```sh
hacopa page open "Guide" --project demo --json
hacopa page create Notes --folder guides --json
hacopa page open "guides/notes" --project demo --json
hacopa page open "Notes" --project demo --json  # exits 1, code: not-found
```

## Searching pages

`search` reads pages and their threads with the tickets (see the core). `--folder <path>` keeps the
pages there and below, with their threads; `--include-archived` adds archived pages.

```sh
hacopa page-folder create ports --json
printf '# Ports\n\n## Linux\nShip a deb for Linux.\nAnd an rpm.\n\n## Windows\nLater.\n' | hacopa page create Ports --folder ports --body - --json
hacopa search linux --json
hacopa search linux windows --in pages --json | jq '{total, terms}'
hacopa search linux --folder ports --paragraph --json
hacopa search linux --include-archived --json
hacopa page show ports/ports --lines 3-5 --json
```
