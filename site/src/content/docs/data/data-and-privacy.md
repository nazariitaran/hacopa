---
title: Data and privacy
description: "Where hacopa keeps your data, and what it never does."
---

hacopa keeps everything on your machine. It has no account and no server, and it makes no network requests. Nothing is written to your repository.

## The data folder

Everything is in `~/.hacopa`:

| Path | What it holds |
| --- | --- |
| `projects/<id>/project.db` | one SQLite database per project |
| `registry.json` | which folders open which project |
| `settings.json` | your user settings |
| `logs/` | a diagnostic log, one file per day, kept 14 days |

Set `HACOPA_HOME` to use another folder. Backing up a project is copying its folder under `projects/`.

## The log

The diagnostic log holds what happened, never what you wrote: its fields are numbers, booleans and ids, and it never holds ticket, page or comment content or an error message. `hacopa logs` prints it, and `--debug` on any command logs at the debug level and mirrors it to stderr.

## The TUI

The only thing about the interface hacopa writes to disk is which folders of the Docs tree you closed, kept with the project: no remembered view, no cache. The TUI does not poll or watch files; it shows outside changes when you press refresh.
