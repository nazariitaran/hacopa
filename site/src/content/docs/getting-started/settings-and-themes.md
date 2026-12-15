---
title: Settings and themes
description: "Configure project and user settings in the TUI or CLI, choose from 22 themes, and pick an icon set."
sidebar:
  order: 6
---

Press `,` anywhere in the TUI to open Settings. The sidebar lists **Project** settings (stored in the current project's database) above **Global** user settings (stored in `~/.hacopa/settings.json` for all projects). Where both scopes support the same setting—such as `theme`—the project setting overrides your global choice. Changes in the TUI save immediately, except `editingKeys`, which takes effect on your next launch.

![The Appearance section of Settings](../../../../../assets/readme/settings.png)

In addition to the settings below, the TUI Settings screen lets you manage a project's ticket statuses and starting status directly under **Project → General** and **Statuses**, browse all keyboard shortcuts under **Global → Keys**, and toggle coding agent skills under **Global → Coding agents**.

## Available settings

| Setting | Scope | Values and behavior |
| --- | --- | --- |
| `theme` | user, project | Any bundled theme name (`hacopa` by default). Set on a project to override your global theme. |
| `icons` | user | `nerd-font` (default) or `unicode`. |
| `name` | user | Your display name, used as the default author on comments you write. |
| `editingKeys` | user | `platform` (default), `mac`, or `pc`. Controls text-editing shortcuts; applies on next launch. |
| `keyBindings` | user | Map of command ids to shortcut lists; see [rebinding keys](../keys/#rebinding-keys). |
| `updateCheck` | user | `true` (default) or `false`. Whether the TUI checks for a newer release at start, at most once a day; see [the update check](../../data/data-and-privacy/#the-update-check). |
| `agentSkills` | user | Coding agents with the hacopa skill installed. Managed via Settings → **Coding agents** or `hacopa skill install` / `remove` (cannot be set directly with `hacopa settings set`). |
| `name` | project | The project's name, used with `--project` in the CLI. |
| `startupPage` | project | `docs` (default) or `board`. Chooses which screen opens when you start the TUI. |
| `hideDoneAfterDays` | project | Whole number from `1` to `9999` (unset by default). Hides tickets in any `complete`-category status (such as `Done`) unchanged for longer than that many days from Tickets views and ticket pickers. Already-selected tickets in pickers, live doc blocks, and the command palette still show them. |

## Changing settings from the CLI

You can inspect and update the same settings from the terminal (aside from `agentSkills`, which is managed by [`hacopa skill`](../working-with-agents/)):

```sh
hacopa settings list
hacopa settings set theme catppuccin-mocha --scope user
hacopa settings set startupPage board
hacopa settings set theme "" --scope project
```

Passing an empty string (`""`) resets a setting to its default. Include `--scope user` or `--scope project` whenever a key exists in both scopes (`theme` and `name`).

## Themes

hacopa bundles 22 built-in themes across dark, light, and high-contrast palettes:

- **Dark (13):** `hacopa` (default), `dark`, `catppuccin-frappe`, `catppuccin-macchiato`, `catppuccin-mocha`, `dracula`, `github-dark`, `gruvbox-dark`, `monokai`, `nord`, `rose-pine`, `solarized-dark`, `tokyo-night`
- **Light (7):** `light`, `catppuccin-latte`, `github-light`, `gruvbox-light`, `rose-pine-dawn`, `solarized-light`, `tokyo-night-day`
- **High contrast (2):** `high-contrast-dark`, `high-contrast-light`

Every theme is verified against WCAG contrast checks in hacopa's test suite, and the two high-contrast themes meet stricter AAA thresholds. You can pick a global theme for all projects and optionally set a distinct project theme so different repositories are easy to tell apart at a glance. This docs site is styled from hacopa's `dark` and `light` themes, while its screenshots use `hacopa`.

## Icons

The `nerd-font` icon set is enabled by default and uses patched Nerd Font glyphs. Switch to `unicode` in Settings → **Appearance** or via `hacopa settings set icons unicode --scope user` if your terminal font does not include Nerd Font icons.
