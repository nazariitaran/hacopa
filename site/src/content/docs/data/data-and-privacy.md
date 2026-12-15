---
title: Data and privacy
description: "Where hacopa stores your data, how upgrades and backups work, and what gets written to disk."
---

hacopa keeps everything local on your machine. It has no user accounts and no cloud backend, and nothing is ever written into your repository. Its only network request is the update check.

## The data folder

By default, all data lives in `~/.hacopa`:

| Path | Contents |
| --- | --- |
| `projects/<id>/project.db` | One SQLite database per project |
| `registry.json` | Maps registered repository folders to their project |
| `settings.json` | Your global user settings |
| `update-check.json` | When the update check last ran and the latest version it found |
| `logs/` | Daily diagnostic logs (kept for 14 days, capped at 50 MiB) |

Set the `HACOPA_HOME` environment variable to store everything in a different directory. Backing up a project is as simple as copying its folder under `projects/`.

## Upgrades and backups

When a newer version of hacopa opens a project database created by an older schema, it first saves a backup copy beside the database as `projects/<id>/project-v<version>-<time>.db` and keeps that backup permanently. If a migration fails, the original database is left untouched and the error message tells you where the backup is.

To restore a backup file:

1. Quit every hacopa process using that project—any open TUI window as well as any CLI commands or agents.
2. Delete `project.db-wal` and `project.db-shm` in the project folder if they exist.
3. Copy the backup file (`project-v<version>-<time>.db`) over `project.db`.

Never skip step 2: if a stale `project.db-wal` file remains next to `project.db`, SQLite will replay it on the next open and corrupt the restored database. The restored file opens cleanly in the hacopa version that created it, and a newer version will migrate it again if opened there.

## What the TUI writes to disk

Browsing in the TUI stays almost entirely read-only. The only interface state hacopa saves to disk is which Docs folders you have collapsed (stored in the project database), and the only implicit write while viewing is marking an Inbox item as read once you open its comment. Starting the TUI also writes `update-check.json`, at most once a day. There is no view cache, no background polling, no timers, and no file watchers—external changes appear only when you press refresh.

## The update check

When you start the TUI, hacopa asks for the latest release version at most once a day: first `https://nazariitaran.github.io/hacopa/latest.json`, then GitHub's latest-release page. The request carries no data about you or your projects. If a newer version exists, the notice line says so, with `brew upgrade hacopa` for a Homebrew install, and Settings → **Updates** shows it too. If the network is down, nothing is shown and the TUI works as usual. The CLI never checks.

Turn it off in Settings → **Updates**, with `hacopa settings set updateCheck false`, or by setting `HACOPA_NO_UPDATE_CHECK=1` in your environment.

## Troubleshooting and logs

Diagnostic logs in `logs/` are rotated daily, retained for 14 days, and pruned to stay within 50 MiB. To protect your privacy, log entries record only structured metadata—timestamps, event names, numbers, booleans, and typed ids. Ticket titles, page content, comments, and error messages are never written to the log.

Use [`hacopa logs`](../../cli/logs/) to inspect recent diagnostic entries, optionally filtered by level:

```sh
hacopa logs
hacopa logs --level error
```

You can change the log level (default `info`) by setting `HACOPA_LOG_LEVEL` to `error`, `warn`, `info`, or `debug`. On any CLI command, passing `--debug` enables debug-level logging for that run and mirrors each log line to stderr while troubleshooting.
