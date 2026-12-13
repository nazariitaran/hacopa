---
title: Keys, palette and rebinding
description: "The keys to start with, the command palette, and changing any key."
sidebar:
  order: 5
---

A few keys to start with:

| Key | Action |
| --- | --- |
| `?` | help: every key that works on the current screen |
| `ctrl+k` (`cmd+k`) | command palette |
| `shift+d` `shift+t` `shift+m` `shift+p` `shift+i` | go to Docs, Tickets, Milestones, Plans, Inbox |
| `/` | filter the list on screen |
| `ctrl+r` (`cmd+r`) | refresh, to see what an agent changed |
| `,` | settings |
| `escape` | back |
| `q` | quit |

The footer shows the main keys of the current screen, and the mouse works too.

## The command palette

The palette finds commands, tickets, pages, milestones and plans as you type. Every action of the TUI is a named command, so anything you can do with a key you can also find there.

![The command palette finding a plan, a milestone and a ticket](../../../../../assets/readme/palette.png)

## Rebinding keys

Each command has an id that never changes, such as `app.quit` or `app.refresh`. The Settings screen lists every command with its id and keys, and a filter that matches a name, an id or a key.

The user setting `keyBindings` maps command ids to the keys you want. A command you name loses its default keys; the others keep theirs. Set it in `~/.hacopa/settings.json`, or with [`hacopa settings`](../settings-and-themes/):

```json
{
  "keyBindings": { "app.quit": ["ctrl+q"] }
}
```

Each key is one key with its modifiers: `ctrl+q`, `shift+t`, `escape`. Write the command key as `super+`, or `mod+` for command on macOS and ctrl elsewhere; `cmd+`, which the Settings screen can show on macOS, is not read. A binding with an unknown id, a string that is not one key, or a key another command of the same screen already has is dropped, and that command keeps its defaults.

## Editing keys

Text fields follow your platform's editing keys: macOS's on macOS, the PC family elsewhere. The user setting `editingKeys` (`platform`, `mac` or `pc`) picks one.
