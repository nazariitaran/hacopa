---
title: Settings and themes
description: "User and project settings, themes and icons."
sidebar:
  order: 6
---

Settings come in two scopes. User settings are yours, in `~/.hacopa/settings.json`; project settings are stored in the project and override yours where both have the key.

```sh
hacopa settings list
hacopa settings set theme catppuccin-mocha --scope user
hacopa settings set startupPage board
hacopa settings set theme "" --scope project
```

An empty value puts a setting back to its default. `--scope` is needed for a key both scopes have.

| Setting | Scope | Values |
| --- | --- | --- |
| `theme` | user, project | a theme name; `hacopa` by default |
| `icons` | user | `nerd-font` (default) or `unicode` |
| `keyBindings` | user | command ids to keys; see [rebinding keys](../keys/#rebinding-keys) |
| `editingKeys` | user | `platform` (default), `mac` or `pc` |
| `name` | user | your name, the default author of comments |
| `name` | project | the project's name |
| `startupPage` | project | `docs` (default) or `board` |
| `hideDoneAfterDays` | project | days from 1 to 9999; the TUI hides Done tickets unchanged for longer from the Tickets page and the ticket pickers; unset by default, which hides none |

The Settings screen of the TUI (`,`) changes the same settings.

![The Appearance section of Settings](../../../../../assets/readme/settings.png)

## Themes

`catppuccin-frappe`, `catppuccin-latte`, `catppuccin-macchiato`, `catppuccin-mocha`, `dark`, `dracula`, `github-dark`, `github-light`, `gruvbox-dark`, `gruvbox-light`, `hacopa` (default), `high-contrast-dark`, `high-contrast-light`, `light`, `monokai`, `nord`, `rose-pine`, `rose-pine-dawn`, `solarized-dark`, `solarized-light`, `tokyo-night` and `tokyo-night-day`.

Every theme passes WCAG contrast checks in hacopa's tests, and the high-contrast themes pass stricter ones. This site takes its colours from the `dark` and `light` themes; its screenshots show `hacopa`.

## Icons

Icons come from a [Nerd Font](https://www.nerdfonts.com) by default. If your terminal has none, `hacopa settings set icons unicode --scope user` switches to plain Unicode icons, which need no special font.
