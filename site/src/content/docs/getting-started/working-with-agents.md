---
title: Working with agents
description: "Install the agent skill, collaborate across the TUI and CLI, search your project, and follow the CLI contract."
sidebar:
  order: 4
---

hacopa is designed around a split workflow: coding agents drive the CLI while you read, review, and steer in the TUI. Everything an agent writes shows up in your TUI as soon as you refresh, and every note or change you make is immediately readable by the agent.

## Install the agent skill

hacopa ships with a built-in skill that teaches coding agents the entire CLI. On your first launch, the TUI detects installed coding agents and offers to set the skill up for you. You can change that selection later in Settings (`,`) under **Coding agents**, or from the terminal:

```sh
hacopa skill list
hacopa skill install
hacopa skill install --agent claude
hacopa skill remove
```

What gets installed is a lightweight stub in each agent's skills directory that points the agent to `hacopa skill show`. Running that command prints the core instructions directly from your hacopa binary, and `hacopa skill show plans`, `docs`, and `admin` load deeper topic guides on demand. Because the content comes from the binary itself, upgrading hacopa updates the skill automatically with no reinstall needed. Every command example in the skill is executed in tests against a fresh project ([`src/core/skill/`](https://github.com/nazariitaran/hacopa/tree/main/src/core/skill)).

| Agent | Folder |
| --- | --- |
| Claude Code | `~/.claude/skills` |
| Codex, and other agents that read `~/.agents` | `~/.agents/skills` |
| Cursor | `~/.cursor/skills` |
| Gemini CLI and Antigravity | `~/.gemini/skills` |
| GitHub Copilot | `~/.copilot/skills` |
| OpenCode | `~/.config/opencode/skills` |
| Pi | `~/.pi/agent/skills` |
| Devin Desktop (Windsurf) | `~/.config/devin/skills` |
| Kiro | `~/.kiro/skills` |

hacopa only writes or removes skill files that carry its own marker, so any custom `hacopa` skill or symlink you maintain yourself is left untouched.

## A typical session together

Once the skill is installed, working with an agent follows a simple back-and-forth loop:

1. **The agent drafts the plan.** In your repository folder, ask your agent to write a spec page in Docs and break the work into tickets with dependencies. The agent uses `hacopa page create`, `hacopa ticket create`, and `hacopa plan create` behind the scenes.
2. **You review in the TUI.** Press `ctrl+r` in hacopa to pull in the updates. Changed pages, tickets, comments, and inbox items appear with a dot so you can jump straight to what is new.
3. **You leave feedback on the exact text.** While reading the spec in Docs, highlight a sentence you want changed—press `v` to select with the keyboard (or drag with the mouse), then press `c` to open an anchored comment thread right beside it.
4. **The agent responds and flags decisions.** The agent reads your comment threads and ticket comments, updates the spec and tickets, and moves work forward. When it hits a question or needs sign-off, it posts a comment with `--inbox` and `--author <name>`.
5. **You clear your Inbox or jump straight in.** The Inbox tab (`shift+i`) shows the unread badge count; opening an item takes you right to the thread or ticket and marks it read (see [the Inbox](../../concepts/comments/#the-inbox)). An agent can also hand you a direct shell command like `hacopa ticket open 12 --project my-app` to open the exact screen it just updated.

## Searching across the project

Both you and your agents can search full text across tickets (titles and descriptions), pages (paths and bodies), and all ticket and page comments in a single command with [`hacopa search`](../../cli/search/):

```sh
hacopa search linux support --json
hacopa search auth --in pages --folder guides --paragraph --json
hacopa search parser --status "In progress" --json
hacopa page show "guides/Install" --lines 40-80 --json
```

Matching is case-insensitive and respects diacritics, ranking items that contain all search words first. Each hit includes its line number and the markdown heading trail above it (`trail`). Narrow results with `--in tickets|pages|comments`, `--folder <path>`, `--status <name>`, or `--include-archived`. By default, `hacopa search` returns up to 3 hits per item and 20 items total; use `--paragraph` for full paragraph context, and adjust pagination with `--per-item`, `--limit`, and `--offset` (in `--json` output, `cut` and `next` tell you what was omitted and how to read further). Once you find a hit, pass `--lines a-b` to `hacopa page show` or `hacopa ticket show` to inspect just the surrounding lines.

Inside the TUI, `/` filters the list on the current screen, while `ctrl+k` opens the command palette to jump to any ticket, page, milestone, plan, or command by name.

## CLI contract

If you are scripting hacopa or integrating an agent without the built-in skill, the CLI follows a small, stable contract.

### JSON output and stdin bodies

Pass `--json` to any command to get a single JSON object or array on stdout; write commands return the created or updated record. Without `--json`, commands print human-readable text. Pass `-` to `--description` or `--body` to read multi-line markdown from stdin (one stdin body per call):

```sh
printf 'Accept --flag value and --flag=value.\n' | hacopa ticket create --title "Parse flags" --description - --tag cli --json
```

### Exit codes and errors

Commands exit `0` on success, `1` on an operational or validation error, and `2` on a usage error. On failure, stdout is empty and stderr prints a single JSON error object:

```json
{ "error": { "code": "validation", "message": "…", "details": { "rule": "cycle", "path": [1, 3, 1] } } }
```

Always branch on `error.code` (and `details.rule` for `validation` errors), never on the human-readable `message`. See [error codes](../../cli/errors/) for the complete list.

### Concurrency with etags

Every ticket, page, milestone, and plan carries an `etag` that changes whenever its fields are edited (reordering does not change an etag). Pass `--if-match <etag>` on updates so a write succeeds only if nothing changed since the record was read; otherwise hacopa fails with `conflict` instead of silently overwriting unseen edits:

```sh
etag=$(hacopa ticket show 1 --json | jq -r .etag)
next=$(hacopa ticket update 1 --status "In progress" --if-match "$etag" --json | jq -r .etag)
hacopa ticket update 1 --status Done --if-match "$next" --json
```

On `conflict`, re-read the item, verify the change still applies, and retry with the new etag. `--if-match` is optional so quick manual CLI edits stay convenient, while both the TUI and the agent skill pass it on every update so neither overwrites the other.

### Addressing items

- **Updates and deletes** for tickets, milestones, plans, pages, and folders always take their numeric id so scripts never accidentally mutate the wrong item.
- **Read and inspection commands** (`show`, `open`, `export`, `plan trace`, and `page check`) accept either a numeric id or a case-insensitive name: a ticket's title, a page's path (such as `guides/Install`), or a plan's or milestone's name.
- **Named references** in flags and comment commands take names or paths rather than ids: `page-comment create <page>` takes a page path, flags like `--milestone` and `--folder` take names or paths, and `status` and `tag` commands always take names. Ticket dependency flags (`--depends-on`, `--add-dep`, `--remove-dep`) take ticket ids.
- **Numeric names and duplicates:** a bare number is always parsed as an id, so wrap a purely numeric title or name in nested quotes (`'"2026"'`). If two tickets share the same title, looking it up by title fails cleanly with `validation` (`ambiguous-title`) and returns the matching ticket ids.
