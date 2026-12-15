---
title: First project
description: "Start a project in your repository, create a ticket or page, and refresh changes from an agent."
sidebar:
  order: 2
---

Open a terminal at the root of a repository you want to track and run `hacopa`:

```sh
hacopa
```

If that folder is not linked to a project yet, hacopa creates one named after the folder and opens the TUI on the Docs page. To pick a specific project name first, run `hacopa init --name my-app` and then `hacopa`. Nothing is written into your repository folder, and any linked git worktree opens the same project automatically; learn more in [projects and folders](../../concepts/projects/).

On your first launch, if hacopa detects supported coding agents on your machine (such as Claude Code, Codex, Cursor, or Gemini CLI), it offers to install the hacopa agent skill so they know how to use the CLI right away.

## Create your first ticket or page

Inside the TUI, press `shift+t` to switch to Tickets, then press `n` to create a ticket and `ctrl+s` (`cmd+s` on macOS) to save it. Or stay on Docs (`shift+d`), press `n` to create a page, and press `e` to open it in the built-in markdown editor (`ctrl+s` / `cmd+s` saves and exits).

You can press `?` on any screen to see its shortcuts, `ctrl+k` to open the command palette, and `q` to quit.

## Driving the same project from the CLI

Agents work on the exact same project through the CLI. Try running a few commands in another terminal pane in the same folder:

```sh
hacopa ticket create --title "Parse flags" --tag cli
hacopa ticket create --title "Write help" --depends-on 1
hacopa ticket update 1 --status "In progress"
hacopa ticket list
```

```text
1  In progress  Parse flags  [cli]
2  To do        Write help
```

To run commands from outside the repository folder, pass `--project my-app`. Run `hacopa help` or browse the [CLI reference](../../cli/) for the full list of commands.

## Pull changes into the TUI

hacopa never polls or watches files in the background. Switch back to the TUI and press `ctrl+r` to pull in those changes; any ticket, page, comment, or inbox item that changed since your last refresh is marked with a dot so you can spot what an agent just touched.

Next: [tour the TUI](../tui/) or set up [working with agents](../working-with-agents/).
