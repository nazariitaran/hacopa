---
title: First project
description: "Create a project, add tickets and open the TUI."
sidebar:
  order: 2
---

In the repository you want to track:

```sh
hacopa init --name my-app
hacopa ticket create --title "Parse flags" --tag cli
hacopa ticket create --title "Write help" --depends-on 1
hacopa ticket update 1 --status "In progress"
hacopa ticket list
```

```text
1  In progress  Parse flags  [cli]
2  To do        Write help
```

`hacopa init` registers the working directory for the new project. From then on, any `hacopa` command run in that folder, or at the root of a git worktree of it, opens the project. Nothing is written to the folder itself; see [projects and folders](../../concepts/projects/).

## Open the TUI

Run `hacopa` with no command in the same folder:

```sh
hacopa
```

It opens on the Docs page, and `shift+t` goes to your tickets. Press `?` for every key that works on the current screen, `ctrl+k` (`cmd+k` on macOS) for the command palette, and `q` to quit. [The TUI](../../tui/overview/) walks through its pages.

From any other folder, name the project:

```sh
hacopa --project my-app
```

## Getting help

`hacopa help` lists every command, and `hacopa help <command>` gives a command's arguments and flags, as `--help` after it does. The same is in the [CLI reference](../../cli/).
