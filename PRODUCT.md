# Product

<!-- impeccable:product-schema 1 -->

## Platform

terminal

A terminal TUI drawn in cells with OpenTUI, plus a CLI. Web and native-app guidance does not apply;
the cell grid, terminal colour and font limits, and keyboard-first use do.

## Users

One developer on their own machine, and the coding agents they run in their repositories. The agent
drives the CLI with `--json`; the developer reads, plans and reviews in the TUI, and uses the CLI too.
No teams and no sharing beyond copying a project's folder.

## Product Purpose

hacopa tracks a project's tickets, docs, milestones and plans from the terminal, so a developer and
their agents work from the same record. Success: an agent can pick up, update and finish work through
the CLI without help, and the developer can see and steer that work in the TUI without leaving the
terminal.

## Positioning

Local, private and terminal-only. Everything lives in `~/.hacopa`: no account, no server, no network
by default, and nothing in the working tree or in git. A hosted tracker cannot claim this, and an
in-repo tracker cannot claim to keep the repository clean.

Supporting facts: the CLI is a stable contract for agents (`--json` on every command, stable exit
codes, a hand-written skill); tickets, markdown pages with live blocks, comments, milestones and
dependency plans sit in one tool and link to each other.

## Operating Context

- Used in a terminal next to a coding agent's session, often in the same repository or a git
  worktree of it; a worktree resolves to its main checkout's project.
- The agent writes through the CLI while the TUI is open; the TUI shows outside changes on a manual
  refresh (`ctrl+r`), never by polling.
- One SQLite database per project under `~/.hacopa/projects/<id>/`; a registry file maps folders to
  projects.
- hacopa tracks its own build in hacopa.

## Capabilities and Constraints

- Tickets: status (categories backlog, unstarted, started, complete), tags, assignee, milestone,
  dependencies, rank. Views: board, table, backlog, detail, form.
- Docs: a folder tree of markdown pages (CommonMark 0.31.2 plus GFM parts), `:::` blocks (tabs,
  expanders, callouts, columns, checkboxes, ticket lists and tables, progress, plans), wiki links,
  code highlighting, Mermaid diagrams drawn in cells with a full-screen diagram view, archiving for
  pages and folders, and portable GFM markdown export.
- Comments: plain comments on tickets, resolvable threads anchored by quote on page text, and an
  inbox of open items.
- Search: full-text search across tickets, pages and comments (`hacopa search`), with scoping by
  kind, status or folder.
- Milestones with progress; plans drawn as a dependency graph in cells, with lanes and tracing.
- Every action is a named command: help, footer hints, the palette and rebinding come from one
  registry. Keyboard and mouse both work.
- Themes are data over semantic colour tokens; the TUI draws no colour that is not a theme token.
  Icons come in a `nerd-font` set (default) and a plain `unicode` fallback that needs no special
  font.
- Screens are checked by hand at 80x24.
- The sole persisted UI state is closed folders in the Docs tree (`folder.collapsed`); nothing else
  about interface state is stored between runs, and the TUI opens on the project's startup page.
- Security: escape sequences are stripped from stored content before drawing; no code runs from
  pages; dependencies are pinned exactly.
- Undecided: access for sandboxed agents, distribution channels, real-time updates.

## Brand Commitments

- The name is `hacopa`, lower case.
- Voice: plain, short, literal English in help, messages and docs.

## Evidence on Hand

- Twenty-two bundled themes in `src/core/themes/` (`hacopa` as default, plus dark, light,
  catppuccin frappé, latte, macchiato and mocha, dracula, github dark and light, gruvbox dark and
  light, high-contrast dark and light, monokai, nord, rosé pine and rosé pine dawn, solarized dark
  and light, tokyo night and tokyo night day).
- `scripts/widget-gallery.tsx` shows the widget kit in any theme; gallery snapshots per theme live in
  the tests.
- Licence: MIT (`LICENSE`).
- No users, testimonials, benchmarks against competitors or pricing yet; do not invent them.

## Product Principles

1. Local and private by default: nothing leaves the machine and nothing lands in the repository.
2. The CLI and the TUI are equal front ends over one service layer; what an agent can do, a person
   can see.
3. Nothing happens on its own: no polling, timers or remembered interface state that can drift from
   the data.
4. Keyboard first, mouse welcome: every action is a command with a key, discoverable from help and
   the palette.
5. Fit the terminal: work at 80x24, within the theme's tokens and the chosen icon set.

## Accessibility & Inclusion

- Every theme passes WCAG 2 contrast checks (4.5:1 for text) on its background, surface, selection
  and comment backgrounds; `src/core/themes/contrast.ts` enforces it in the tests.
- High-contrast dark and light themes ship.
- Icons default to `nerd-font`, with a plain `unicode` fallback (`icons: "unicode"`) that needs no
  special font.
