# Settings and themes

Sections refer to each other by name; they may be in a sibling file of `docs/`.

## Settings

- The keys, their types, defaults and rules are in `src/core/settings.ts`; the files and rows are
  read and written in `src/store`, and changed only through `src/service/user-settings.ts` (the user
  settings) and `src/service/project-settings.ts` (the project settings). `user-settings.ts`
  reaches no project store, so reading user settings loads no SQLite code: CLI fast paths stay lean
  and the TUI reads them before its first frame.
- User settings are `settings.json` in the data folder; project settings are rows of `setting`. The
  file holds only the keys that are set. A missing file is all defaults, and reading creates nothing.
- A file that does not parse, an unknown key or a bad value is a `validation` error with the rule
  `settings-file`. It fails every command except `--version` and help, and is never written over.
  Writes take no lock: of two writes at once, the last rename wins.
- A theme name being set, in either scope, is checked by `checkThemeName`; the store checks it too
  when it writes a project's theme. A stored name is only checked as a name
  (`checkStoredThemeName`), so a hand edit does not stop every command; an unknown stored theme
  falls back to `hacopa` in the TUI with a notice.
- Renaming a project takes the registry lock, checks the name against the registry, writes the
  database, then the registry. A stop between the two leaves the old name in the registry, which
  still opens the project, and the next rename writes both. The project's folder never moves.
- `agentSkills` lists where the hacopa skill is installed (see "Skill commands" in `docs/cli.md`).
  Unset (`undefined`) means the TUI has not asked about it yet, and an empty list (`[]`) is the
  answer no. `settings set` refuses `agentSkills` (even with `""` to reset) because the skill files
  on disk must stay in sync with it: only `hacopa skill install` and `hacopa skill remove` change
  it. A stored id no target has still reads, so a file written by another version does not stop
  every command; a new value names known targets only.
- `updateCheck` (default `true`) turns the TUI's update check on or off; any non-empty
  `HACOPA_NO_UPDATE_CHECK` turns it off too. The check asks for the latest release at most once a
  day: `latest.json` on the docs site first, then the `Location` of GitHub's `releases/latest`
  redirect (`src/core/update-check.ts`), each with a 3 s timeout. Its time and answer go to
  `update-check.json` in the data folder, a cache: one that is missing, does not read or is dated
  in the future is checked again and written over, and a write that fails is ignored. A check no
  source answers also waits a day. These URLs are built into every binary: a source that moves
  leaves the other to old binaries.
- No setting stores interface state. The only interface state on disk is the Docs tree's closed
  folders, a column of each folder's row.

## Themes and icons

- `src/core/themes/` holds the themes as data (`tokens.ts` defines the semantic tokens). A theme
  file calls `defineTheme(name, kind, colours)`, which refuses a missing token, an unknown key and
  a colour that is not `#rrggbb`. A new theme is a file there and an entry in `THEMES` in
  `registry.ts`; the registry and contrast tests then check it.
- A theme taken from a published palette names the palette and its version at the top of its file,
  and each token's line names the palette colour it takes. A palette colour that fails the contrast
  check is replaced by another of the palette that fits the role, or else shifted in lightness by
  the least that passes, with a comment naming the original. The built-in tokenizers in
  `src/core/markdown/syntax/` emit `syntax*` tokens directly.
- `checkContrast(theme)` (`contrast.ts`) enforces WCAG 2 contrast on every theme: 4.5:1 for text
  pairs (`CONTRAST_PAIRS`) on `background`, `surface` (unfocused cursor row) and `selection`
  (focused cursor row), plus `text`, coloured foreground tokens and `syntax*` on `commentHighlight`
  and `commentActive`, `syntax*` on `surface`, `text` on `codeLabel` (a code block's language
  tag), and `background` on `caret`. Meaningful non-text indicators (`fieldBorder`, `caret`,
  `iconFolder`, `iconPage`, and `focus`) are checked at 3:1, while decorative `border` stays subtle. It also checks `PLAN_CARD_PAIRS`, plan edge colours on
  both lane bands, and `diagramFaded` on `background` and `surface`. High-contrast themes pass the
  same matrix with minimums raised to 7:1 (text) and 4.5:1 (indicators).
- `tests/tui/widgets/widget-colours.test.tsx` draws each widget, focused and not, in a theme whose
  every token is a colour of its own, and snapshots which token each part draws in; a change to a
  widget's colours changes it, and `bun test --update-snapshots` writes the new one for review. A
  theme's own colours change no snapshot.
- `src/core/icons.ts`: the icon sets, `nerd-font` (the default) and `unicode`, chosen by the user
  setting `icons`; hacopa does not guess the set. Every icon is one UTF-16 unit and
  `Bun.stringWidth` 1: a Nerd Font icon is a private-use glyph below U+FFFF.
- The `nerd-font` set is checked against Nerd Fonts 3.5.1: `icons.ts` builds it from one table of
  each icon's glyph name (`nf-cod-check`) and character, and `tests/core/themes.test.ts` pins each
  name to its code point in that release's `glyphnames.json`. Each icon is in the private use area,
  U+E000 to U+F8FF, and none is in U+F000 to U+F0FF, where symbol fonts such as Wingdings map their
  glyphs, so a terminal falling back from a font without the icon cannot draw one of theirs.
