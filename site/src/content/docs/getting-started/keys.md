---
title: Keys, palette and rebinding
description: "Core keyboard shortcuts, the command palette, custom keybindings, and text editing keys."
sidebar:
  order: 5
---

Throughout the TUI, `ctrl+` shortcuts always work across every terminal (on macOS, some shortcuts like `cmd+s` also work when your terminal passes Command through, though most terminals intercept `cmd+f`, `cmd+k`, and `cmd+r`). The footer shows the main actions available on the current screen, and the mouse works for clicking tabs, rows, links, and checkboxes as well as selecting text.

| Key | Action |
| --- | --- |
| `?` | Show every shortcut available on the current screen |
| `ctrl+k` | Open the command palette |
| `shift+d` `shift+t` `shift+m` `shift+p` `shift+i` | Switch to Docs, Tickets, Milestones, Plans, or Inbox |
| `/` | Filter the list on the current screen |
| `ctrl+f` | Find text in the open document |
| `ctrl+r` | Refresh to load changes from outside the TUI |
| `,` | Open Settings |
| `escape` | Go back, close a dialog, or clear a filter |
| `q` | Quit from top-level screens |
| `ctrl+c` | Quit from anywhere |

`q` only quits when you are on a normal browsing screen—it will never quit while you are typing in a form, dialog, filter, or page editor. `ctrl+c` works from anywhere, prompting first if you have unsaved edits (a second `ctrl+c` quits immediately).

## The command palette

Press `ctrl+k` to search commands, tickets, pages, milestones, and plans from anywhere in the TUI. Every TUI action is a named command, so anything you can trigger with a shortcut can also be run from the palette without memorizing the key.

![The command palette finding a plan, a milestone and a ticket](../../../../../assets/readme/palette.png)

## Rebinding keys

Every TUI command has a stable command id such as `app.quit` or `app.refresh`. Open Settings (`,`) and select **Keys** to browse the full list of commands, filter by name, id, or shortcut, and see the exact command id for any action.

To customize shortcuts, set `keyBindings` in `~/.hacopa/settings.json` (or via [`hacopa settings`](../settings-and-themes/)). Any command you list replaces its default shortcuts with the keys you specify, while every other command keeps its defaults:

```json
{
  "keyBindings": { "app.quit": ["ctrl+q"] }
}
```

Write each binding as a single key with modifiers, such as `ctrl+q`, `shift+t`, or `escape`. Even though the Settings screen displays `cmd+` on macOS, write `super+` in `settings.json` for the Command key, or write `mod+` to map to Command on macOS and Ctrl on Linux. Because some terminals intercept `cmd+` or do not support the Kitty keyboard protocol, `ctrl+` always works as a fallback for `mod+` shortcuts. If an entry uses an unknown command id, an invalid key string, or a key that conflicts with another command on the same screen, hacopa ignores that binding and keeps the command's defaults.

## Editing keys

Text fields and the markdown editor follow your platform's standard editing shortcuts by default (macOS shortcuts on macOS, PC shortcuts elsewhere). If you work over SSH, inside tmux, or simply prefer the other family of copy, paste, and word-movement keys, set `editingKeys` to `mac`, `pc`, or `platform` (automatic) in Settings under **Keys** or with `hacopa settings set editingKeys pc --scope user`. Changes to `editingKeys` take effect the next time you launch hacopa.
