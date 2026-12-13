---
title: Working with agents
description: "The CLI contract for agents: JSON output, exit codes, etags and the skill."
sidebar:
  order: 2
---

The CLI is a contract for agents. What an agent can do through it, you can see and do in the TUI.

## The skill

hacopa ships a skill that teaches an agent the whole CLI. The first time the TUI opens, it offers to install the skill for the coding agents it finds; Settings, under Coding agents, changes that later, and so does the CLI:

```sh
hacopa skill list
hacopa skill install
hacopa skill install --agent claude
hacopa skill remove
```

The installed skill is a short stub in each agent's skills folder that tells the agent to run `hacopa skill show`. That prints the core of the instructions from the binary, and `hacopa skill show plans`, `docs` and `admin` print the rest when a task needs them. So the skill always matches the hacopa you have, and an upgrade needs no reinstall. Every example in it runs as a test against a fresh project ([`src/core/skill/`](https://github.com/nazariitaran/hacopa/tree/main/src/core/skill)), so it stays in step with the CLI.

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

hacopa only ever changes a skill folder it wrote, which its `SKILL.md` marks, so a skill of your own named `hacopa`, or a link there, is left alone.

The rest of this page is the contract the skill teaches, in short.

## JSON output

With `--json`, every command prints one JSON document on stdout, an object or an array, and a write prints what it wrote. Without it, the output is text for people.

Bodies come from stdin: `--description -` and `--body -` read all of it, one body per call.

```sh
printf 'Accept --flag value and --flag=value.\n' | hacopa ticket create --title "Parse flags" --description - --tag cli --json
```

## Exit codes and errors

The exit code is 0 on success, 1 on an error and 2 on a usage error. On failure, stdout is empty and stderr holds one object:

```json
{ "error": { "code": "validation", "message": "…", "details": { "rule": "cycle", "path": [1, 3, 1] } } }
```

Branch on `code`, never on the message. The codes are a fixed set, listed in [error codes](../../cli/errors/); a `validation` error names the rule it broke in `details.rule`.

## Etags

Every ticket, page, milestone and plan has an etag that changes with each edit. `--if-match` works as HTTP's `If-Match` does: pass back the etag you read, and the write goes through only if nothing changed since. Otherwise it fails with `conflict` instead of overwriting a change the agent has not seen:

```sh
etag=$(hacopa ticket show 1 --json | jq -r .etag)
next=$(hacopa ticket update 1 --status "In progress" --if-match "$etag" --json | jq -r .etag)
hacopa ticket update 1 --status Done --if-match "$next" --json
```

On `conflict`, show the thing again, check the change still makes sense, and retry with the new etag. A move changes no etag.

The flag is optional: a write without it always goes through, so a person can change a status without looking up an etag first. The skill tells agents to pass it on every update, and the TUI saves the same way, so neither overwrites the other's changes.

## Addressing things

A command that changes or deletes a ticket, milestone, plan, page or folder takes its id. `show`, `open`, `export`, `plan trace` and `page check` also take a name, ignoring case: a ticket's title, a page's path, a plan's or milestone's name. Flags that name a status, milestone, folder or page, such as `--milestone` or `--folder`, take its name; flags that name a ticket, such as `--depends-on` or `ticket move --before`, take its id.

## Finding things

`hacopa search` reads tickets, pages and comments in one call and returns the matching lines grouped by item, with the headings above each hit; an item holding any of the words matches. It shows 3 hits per item and 20 in all: `cut` says what was left out, and `next` gives the `--offset` and `--per-item` that read on. `page show` and `ticket show` take `--lines` to read the part around a hit, numbered as search numbers them:

```sh
hacopa search linux support --json
hacopa page show "guides/Install" --lines 40-80 --json
```

## The working loop

List what is unstarted, pick a ticket whose dependencies are complete, start it, do the work, finish it:

```sh
hacopa ticket list --category unstarted --json
hacopa plan show Rollout --json | jq '[.layout.nodes[] | select(.readiness == "ready" and (.outside | not)) | .ticket]'
```

After it creates or changes something, an agent can hand you a line such as `hacopa ticket open 12 --project my-app`, which opens the TUI on that ticket.
