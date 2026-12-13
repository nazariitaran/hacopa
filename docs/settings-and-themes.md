# Settings and themes

Sections refer to each other by name; they may be in a sibling file of `docs/`.

## Settings

- The keys, their types, defaults and rules are in `src/core/settings.ts`; the files and rows are
  read and written in `src/store`, and changed only through `src/service/user-settings.ts` (the user
  settings) and `src/service/settings.ts` (the project settings). `user-settings.ts` reaches no
  project store, so reading the user settings loads no SQLite code: the TUI reads them before its
  first frame.
- User settings are `settings.json` in the data folder; project settings are rows of `setting`. The
  file holds only the keys that are set. A missing file is all defaults, and reading creates nothing.
- A file that does not parse, an unknown key or a bad value is a `validation` error with the rule
  `settings-file`. It fails every command except `--version` and help, and is never written over.
  Writes take no lock: of two writes at once, the last rename wins.
- A theme name being set, in either scope, is checked by `checkThemeName`; the store checks it too
  when it writes a project's theme. A stored name is only checked as a name
  (`checkStoredThemeName`), so a hand edit does not stop every command; the TUI draws the default
  theme for it and shows a notice.
- Renaming a project takes the registry lock, checks the name against the registry, writes the
  database, then the registry. A stop between the two leaves the old name in the registry, which
  still opens the project, and the next rename writes both. The project's folder never moves.
- `agentSkills` lists where the hacopa skill is installed (see "Skill commands" in `docs/cli.md`).
  Unset means the TUI has not asked about it yet, and an empty list is the answer no. A stored id
  no target has still reads, so a file written by another version does not stop every command; a
  new value names known targets only.
- No setting stores interface state. The only interface state on disk is the Docs tree's closed
  folders, a column of each folder's row.

## Themes and icons

- `src/core/themes/` holds the themes as data. A theme file calls `defineTheme(name, kind, colours)`,
  which refuses a missing token, a key that is no token and a colour that is not `#rrggbb`. A new
  theme is a file there and an entry in `THEMES` in `registry.ts`; the registry and contrast tests
  then check it.
- A theme taken from a published palette names the palette and its version at the top of its file,
  and each token's line names the palette colour it takes. Tokens map by role: background the
  palette's base, surface its slightly raised background, border decorative borders, fieldBorder
  the 3:1 edge on fields that have no other boundary, text its foreground, muted text its
  subdued text, accent and focus two different hues, selection its selection or highlight
  background, commentHighlight and commentActive warm tint backgrounds for anchored and active
  reader comments, caret a high-contrast block cursor background, and the status categories grey
  (backlog), blue (unstarted), yellow or orange (started) and green (complete). The plan's tokens:
  a card by category its status colour darkened (lightened in a light theme) toward the background
  until it is a background, the selected card the selection, a faded card and an outside card one
  background set apart from both lane bands (`background` and `surface`), `planFaded` a faint text
  fainter than muted text, `planReady` and `planBlocked` distinct colours for the ready and blocked
  readiness marks, and the two sides of a trace two hues apart from the status categories (orange
  for needs, purple for unblocks where the palette has them). `diagramFaded`, what a diagram fades
  while something else is focused, is a faint text fainter than muted text, as `planFaded` is; a
  diagram's other colours are existing tokens. `iconFolder` and `iconPage` colour the
  Docs tree's icons, a yellow for folders and a cyan or blue for pages. A palette colour
  that fails the contrast check is replaced by another of the palette that fits the role, or else
  shifted in lightness by the least that passes, with a comment naming the original.
- `checkContrast(theme)` (`contrast.ts`) measures each pair in `CONTRAST_PAIRS` on the background,
  the surface and the selection, since the widgets draw the cursor row on `selection` with focus and
  on `surface` without. The `syntax*` tokens colour code blocks, which are drawn on `surface` and
  comment highlights. On `commentHighlight` and `commentActive`, it measures `text`, the coloured
  foreground tokens and the `syntax*` tokens; it also measures `background` on `caret`. Non-text UI
  indicators that carry meaning on their own (`fieldBorder` on `background` and `surface`, `caret`
  on `background`, `surface`, `selection`, `commentHighlight` and `commentActive`, `iconFolder` and
  `iconPage` on `background`, `surface` and `selection`, and `focus` via the coloured tokens) are checked at 3:1, while decorative
  `border` stays subtle. Every theme passes the same check; the high-contrast themes also pass it
  with each minimum raised, 4.5:1 to 7:1 and 3:1 to 4.5:1. On the plan's card backgrounds it measures what a card draws there (`PLAN_CARD_PAIRS`),
  and the plan's edge colours on both lane bands; it measures `diagramFaded` on `background` and
  `surface`, where a diagram's lines and boxes are.
- The `syntax*` tokens map by role too: keywords, strings, escapes, comments, numbers and constants,
  functions, types (and modules, decorators and JSX tags), properties, operators, punctuation, and
  markdown's headings and links, and a diff's inserted and deleted lines (the palette's green and
  red, as `success` and `error` take them). A theme from a published palette takes them from its syntax colours
  where it has them (Primer's `prettylights-syntax-*`), else from the palette's usual editor roles.
  The built-in tokenizers in `src/core/syntax-highlight.ts` emit `syntax*` tokens directly.
- `tests/tui/widgets/widget-colours.test.tsx` draws each widget, focused and not, in a theme whose
  every token is a colour of its own, and snapshots which token each part draws in; a change to a
  widget's colours changes it, and `bun test --update-snapshots` writes the new one, which a person
  reviews. A theme's own colours change no snapshot.
- `src/core/icons.ts`: the icon sets, `nerd-font` (the default) and `unicode`, chosen by the user
  setting `icons`; hacopa does not guess the set. Every icon is one UTF-16 unit and
  `Bun.stringWidth` 1: a Nerd Font icon is a private-use glyph below U+FFFF.
- The `nerd-font` set is checked against Nerd Fonts 3.5.1: `icons.ts` builds it from one table of
  each icon's glyph name (`nf-cod-check`) and character, and `tests/core/themes.test.ts` pins each
  name to its code point in that release's `glyphnames.json`. Each icon is in the private use area,
  U+E000 to U+F8FF, and none is in U+F000 to U+F0FF, where symbol fonts such as Wingdings map their
  glyphs, so a terminal falling back from a font without the icon cannot draw one of theirs.
