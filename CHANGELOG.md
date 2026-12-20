# Changelog

All notable changes to hacopa, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

## [1.0.1](https://github.com/nazariitaran/hacopa/releases/tag/v1.0.1) - 2026-12-20

### Added

- Search in the reader with `ctrl+f`.
- Click an inline diagram to open it full screen.
- Wide code blocks scroll sideways in the reader.
- Syntax highlighting for Rust, YAML and Dockerfile code blocks, and for commands and flags in shell blocks.
- `hacopa page show` counts a page's open comment threads.
- Release notes: each GitHub release now lists what changed, and the docs site has a Release notes page.

### Changed

- The ticket picker stays open while you pick several tickets, and keeps the picked ones at the top of the list; `escape` closes it with the picks kept.
- The ticket view names its dependency lists "Depends" and "Blocks".
- Inline diagrams sit in a frame and take up to four-fifths of the screen's height; taller ones are cut at the bottom.
- A code block's language shows as a tag in its top-right corner.
- The label at the right of the header names the screen `escape` returns to, and a click on it goes there.

### Fixed

- Markdown links to web pages open from the terminal on click, as bare URLs do.
- A click on a header tab asks before it drops unsaved work.

## [1.0.0](https://github.com/nazariitaran/hacopa/releases/tag/v1.0.0) - 2026-12-15

The first release of hacopa, a terminal project tracker for you and your coding agents. It installs with Homebrew on macOS 13 or later and on Linux with glibc 2.39 or later, arm64 and x64.

### Added

- Tickets with custom statuses, tags, assignees, milestones, dependencies, markdown descriptions and comments, in Board, Table and Backlog views.
- Milestones with target dates and progress, and plans that show a slice of tickets as a dependency graph, with optional lanes per assignee.
- Docs: a folder tree of markdown pages with wiki links, highlighted code blocks, Mermaid diagrams, layout blocks and live blocks of tickets, tables, progress bars and plans. Pages can be edited in the TUI, archived, exported as standard markdown and checked for broken links.
- Comment threads anchored to quotes in a page, and an Inbox that collects the comments your agents flag for you.
- A CLI for agents: `--json` output, bodies on stdin, stable exit and error codes, etag conflict protection and full-text search across tickets, pages and comments.
- A built-in skill that teaches coding agents to use hacopa, offered when the TUI finds an installed agent, or installed with `hacopa skill install`.
- A keyboard-first TUI with a command palette, 22 themes, configurable keybindings, and Nerd Font or plain Unicode icons.
- Local data: one SQLite database per project under `~/.hacopa`, nothing added to your repository, and no network request but a daily update check you can turn off.
