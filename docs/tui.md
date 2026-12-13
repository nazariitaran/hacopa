# TUI

Sections refer to each other by name; they may be in a sibling file of `docs/`. What each screen
looks like and which keys it binds is in the code and its tests, and the app's help screen lists
the keys; this file holds the mechanics behind them.

## Start-up and exit

- `src/main.ts` opens the TUI when `process.stdout.isTTY` and `tuiLine()` (`src/cli/tui-line.ts`)
  takes the line: none, only `--project <name>`, or an open command (`ticket|page|plan|milestone
  open`) with at most `--project`. Any other line, a malformed open command included, and any line
  without a terminal, runs the CLI. It loads `src/tui/main.tsx` with `import()`, so the CLI never
  loads OpenTUI.
- The TUI runs React's production build: the development build records a `performance` measure on
  every commit and never clears them. Bun picks the JSX runtime from `NODE_ENV` when it starts, so
  code cannot switch it later (production React with development JSX crashes on `jsxDEV`). The
  shebang of `src/main.ts` sets `NODE_ENV=production`, which is how `bun link` runs it; a compiled
  build needs `--define process.env.NODE_ENV="production"`, since `bun build` defines it as
  `development`. `bun src/main.ts` and the tests run the development build.
- The shebang also passes `--no-env-file`: Bun otherwise loads the `.env` files of the working
  folder, which is the user's project, and one that sets `HACOPA_HOME` would move the data folder.
- `src/main.ts` removes `DEV` before it loads the TUI: with `DEV=true`, OpenTUI's React binding
  loads React DevTools, which opens a WebSocket.
- An open command's target is pushed over the startup page once the project loads
  (`showTarget()`), so `escape` goes to that page. With a target, `no-project` fails the start-up
  like any other lookup failure, instead of creating a project; a target the project does not have
  becomes the notice.
- `runTui()` first creates the logger (front end `tui`); a data folder that cannot be resolved
  writes one stderr line and exits 1. Before it touches the terminal, it looks the project up
  (`findOrCreateProject()`). `no-project` is no failure: it creates a project named after the
  folder (`resolveOrCreateProject()`), adding `-` and three random lowercase letters when the name
  is taken. The start page, which creates or links a project by hand, is never opened. Any other
  failure writes one `hacopa: <message>` line to stderr and exits with `exitCodeOf()`, before any
  byte reaches the terminal.
- The order after that: send `console.*` to the log, install
  the signal and error handlers, write the title save and `\e[?1049h`, then create the renderer. If
  the renderer fails to start, or `destroy()` or `renderer.closed` fails, hacopa leaves the
  alternate screen and pops the title itself. An ending that comes while the renderer starts waits
  for it and destroys it at once. `startLook(env)` reads the user's theme and icons before anything
  is written, so the renderer is created with that theme's background.
- The tree, outermost first: the error boundary, `KeymapProvider`, `LookProvider`,
  `AppSlotProvider`, `CommandsProvider`, `EditingKeysProvider`, and inside it `SelectionClipboard`
  beside the root frame.
- Every way out ends in one place, after `renderer.closed`: it closes the project and the clipboard,
  restores the title, writes `tui.exit` and exits. Quit exits 0, a signal `128 + n`, and a
  crash (the error boundary, `uncaughtException`, `unhandledRejection`, a renderer that fails to
  start) logs `tui.crash` with the stack, prints one stderr line pointing to the log file and exits 1.
- The project is opened after the first frame, so a failed migration or a `schema-version` refusal
  comes after the terminal is taken. Such an open failure (`startFailure()`) ends the TUI the same
  way: the notice of the open, whole, is the stderr line after the terminal is restored, and it
  exits 1. The shell never stays up without the project, where the notice line would cut the
  message, a migration copy's path included, to the screen's width.
- Once the project is open, `offerAgentSkill()` (`src/tui/settings/agent-offer.ts`) asks whether
  to install the hacopa skill, while `agentSkills` is unset and an agent is found under `HOME`. Any
  answer is stored, a cancel as the empty list; quitting with the question open stores nothing, so
  it is asked again. The settings' Coding agents section changes it later through the same action,
  `setAgentSkill()`, which goes through `installAgentSkills()` or `removeAgentSkills()`, so it
  works from the settings file as it is then, not the state the screen drew.
- `HACOPA_TEST_CRASH=component|timer|promise` is for tests only (`src/tui/test-crash.tsx`).

## Commands and keys

- Every action is a command in `APP_COMMANDS` (`src/tui/commands/app-commands.ts`): an id, a title,
  a layer, its default keys and a `run` handler. A handler returns `false` when it had nothing to
  do, so the key goes on to the next binding that matches it. A new action adds an entry; an
  existing entry's id never changes, since it is what `keyBindings` names.
- `createCommandRegistry()` refuses a command with no title, an id that is not dotted, no layer, an
  id given twice, a default that is not one key, and two commands of one layer sharing a default key.
- A layer is `global`, `stack`, `page:<name>`, `overlay:<name>` or `field:<name>`; priority, highest
  first: field, overlay, page, stack, global. **Every layer but a field layer is off while a field
  has focus** (`renderer.currentFocusedEditor`), so typed letters reach the field; a key that must
  work in a field goes in that field's layer. A field layer must be given the field's ref and is
  active only while it has focus; with `within: true` it is active while focus is on the target or
  anything inside it, and ranks below the other field layers (`WITHIN_PRIORITY`), so the focused
  widget takes a key first and can pass it on. A page or overlay that is not on top passes `active`.
- A field, overlay or page layer that binds `escape` takes it before `screen.back`, which outranks
  only `global`.
- Focus moves by `tab` and `shift+tab`, which wrap, and by the arrows, which stop at the ends. An
  arrow moves focus only when the focused widget has no use for it: a `RowsControl` action returns
  `false` when it did nothing (a move past the first or last row, `right` on a tree leaf), so the
  key goes on to the walk of the part around it, in a lower layer. A command that binds an arrow
  in a field layer, `within` ones included, returns `false` while `arrowInField()`
  (`src/tui/widgets/commands.ts`) says the focused text field still moves its cursor with it, or
  it takes the key from the field. Which arrows walk a screen's parts follows its layout: `up` and
  `down` for parts stacked in a column, `left` and `right` for panes side by side. An arrow
  command is `available` only where it would move, so help lists the lower one that gets the key.
- `mod+<letter>` is also bound to `ctrl+<letter>` (`withCtrlPartners()` in `registry.ts`), since
  without the Kitty keyboard protocol `cmd+r` arrives as a plain `r`.
- `ctrl+c` copies while there is a selection (`selection.copy`, which returns `false` when empty)
  and quits otherwise; in a focused field it never quits. In a dialog or a form, `ctrl+c` is the
  only key that quits; the palette's Quit still does.
- Quit asks first while any component on the stack that calls `useUnsavedWork()`
  (`src/tui/shell/unsaved-work.ts`) holds work, and `ctrl+c` in that question quits. A new form,
  editor or composer that holds typed text calls it, or quit loses the text without asking.
- `ConfirmDialog` opens on its cancel button: every confirm guards a delete, a discard or a quit.
- The keymap is the registry: `keymap.getCommandEntries()` lists the commands with their bindings,
  and help, the footer and the palette read it; none has a list of its own.
- Rebinding: `keyBindings` in `settings.json` replaces a command's default keys. A key string must
  be one key (`cmd+q` and `esc` are not). An unknown id, a string that is not one key, or a key
  another command of the same layer has drops that command's whole entry and its defaults stay,
  with a warn line that holds ids only, never a key string.
- A spec's `available(context)` is false while the command could do nothing however it is run;
  `availableCommands()` leaves such a command out. A command that is not available takes no key
  from a lower layer, in the footer, help and the palette, since its run passes the key on. The
  footer re-reads availability on every app-state change and on every notice of
  `src/tui/commands/availability.ts`: a view whose checks read its own React state calls
  `useAvailabilityReport(value)`, which notifies from a layout effect.
- Every Tickets view reports the ticket under its cursor with `useShownTicket(() => id | null)`,
  called once per render; only the view knows its order, filter and which part holds the cursor.
  Every command that acts on "the ticket under the cursor", and its `available` check, goes through
  `shownTicket(app)`.
- The footer shows one hint per command of the active layers, skipping a key a higher layer took,
  and a spec's `footer` field says how. The actions come in `HINT_ORDER` (`footer.tsx`) by title on
  every page, so a new action's hint title is one of its words or goes into that list. What does
  not fit is left out a whole hint at a time (`fitParts()`): the moves and the `essential` hints
  stay longest, then the actions, then the editing and view keys, then the global keys, and within
  one of these the first hint that does not fit drops every later one. The footer's text in each
  view at 80 and 120 columns is pinned by `tests/tui/tickets/tickets-footer.test.tsx`.
- One word per role in hint titles: `enter` is Open on a list of things, Choose on a picker field,
  in a select and in a palette that chooses one item, Done in a palette that picks several, and a
  button's own label on a button; `esc` is Back on a pushed screen, Cancel in a dialog, a form or
  an editor, and Close on an overlay; `tab` and `shift+tab` that move focus are Next and Previous.
  Keys show through `formatKey()` (`key-format.ts`), and a list of key strings, a user's included,
  through `formatKeys()` (`key-hint.ts`), which drops the `cmd+` keys the footer drops.
- A `footer.order` given as a function is read with the command context on each footer draw, so
  what it reads must notify the footer as an `available` check's does.

## Widget kit

- `src/tui/widgets/` is the widget kit, and stored content reaches the screen only through it.
  `Text` takes children only (strings, numbers, `Span`s, fragments and arrays of them; any other
  element throws, since OpenTUI types every JSX element as `ReactNode` and the type cannot refuse
  it). `Line` is one line, cut at the end with `…` to the width its layout gives it, its line breaks
  and tabs made spaces; in a row it needs `width` (with `shrink` it may give up cells) or `grow`.
  Both strip escape sequences from every string with `core/sanitize`.
- Widths are display cells from `Bun.stringWidth`, and a cut never splits a grapheme. OpenTUI drops a
  box title wider than the box less 4 cells; `fitTitle` shortens it to fit.
- The kit's own Core renderables (`renderables.ts`, registered with `extend()` on import:
  `kit-line`, `kit-box`) cut their text again on every layout in `onResize`, so a resize needs no
  React state. `kit-scroll-bar` is OpenTUI's scroll bar registered under that name.
- The caller owns the state: the cursor, focus, values, a table's sort, a tree's open nodes. The
  widgets take `FocusProps` (`focused`, `onFocusRequest`, `active`); a click asks for focus and never
  relies on the renderer's, which runs with `autoFocus: false`. Each widget ties its actions to the
  box that takes focus with `useControl()`, and its commands find them with `nearest()`: the focused
  renderable's control, or the nearest box around it that has one. A command with nothing to do
  returns `false`.
- A scrollbar stands one cell from what it scrolls in every widget: the rows, the reader, the thread
  panel, the ticket comments and the board's columns keep that cell beside the content, and the bar
  is the last column before their border or edge.
- `List`, `Tree` and `Table` draw only the rows on screen. A cursor key that is gone keeps the
  cursor's place. A cursor move scrolls as little as it takes to show the cursor; the wheel scrolls
  and leaves it. Row keys are `WIDGET_COMMANDS` (`field:rows`, `field:tree`), registered on each
  widget's own box, so they are active only while that widget has focus.
- A `Tree` row whose label is cut shows the whole label under the mouse, in an absolute box that
  runs past the tree's right edge. As with the select's list, the box that holds the tree raises
  itself with `zIndex`, or what is beside the tree draws over it.
- `Select`'s list is an absolute box with the `surface` background and `zIndex`. `zIndex` orders a
  box among its siblings only (row W3 of `docs/opentui-notes.md`), so the select raises itself while
  open, and a box that holds it raises itself too (the form raises its focused field).
- The open list fits inside every box that clips the select (any box whose `overflow` is not
  `visible`, and the screen): `roomAround()` measures the rows above and below on the last frame's
  layout. No event tells a box that it moved (row W5 of `docs/opentui-notes.md`), so the list's
  `renderBefore` measures again on each frame drawn while it is open.
- `Form` owns which field has focus. Its keys are a `focus-within` layer on its box, so a focused
  widget's own key comes first (`escape` in an open select closes the list). `changed` compares the
  values with those the form was mounted with; a form opened again on other values, as after a
  reload, gets a new `key`. A form that is one part of a page uses `onFieldLeave`, `onPassFocus` and
  `entry` to hand focus on at its ends. `onPassFocus` is for `tab` only: an arrow past an end goes
  on to the page's own keys, or stops there while a text field has focus, since the page's keys are
  off then. A select at its first or last option keeps `left` and `right`, so they never leave
  the form. A layout that changes with the screen gives the fields in the order it shows them, and
  focus stays on the same field when that order changes.
- A `Form` scrolls only when its parent lets its box shrink; one held in a box with `flexShrink: 0`
  takes the height of its fields. Scrolled, its top row is a field's first, unless the focused field
  is taller than the room; while fields lie below what it shows, a `↓ More below` row under its
  clipping box says so, which leaves the fields one row less. It clips only while its fields overflow, so in a form that fits an
  open select's list can reach past the last field. It reads sizes and places with `getLayout()`:
  inside an `onSizeChange` a renderable's own `y` and `height` can still be the last frame's. Each
  field's box has an `onSizeChange` too, since a message that moves from one field to another
  leaves the total height as it was. A focused part taller than the room shows as much of its top
  as keeps a text area's cursor in view; `onCursorChange` does not fire for a cursor key, so the
  form checks the cursor on each frame (`renderBefore`) while a text area has focus. A scroll that a
  change of size or a cursor move calls for shows in the frame after it. An open select counts the
  form as a clipping box while its fields overflow, so its list opens inside the rows in view.
- A `Form` given `arrange` scrolls nothing, so the layout fits its screen by itself: a part that
  grows with the data is capped, and one field takes the rows left. The boxes around the focused
  field raise themselves, or an open select's list is drawn under its neighbours.
- `Dialog` keys are a `focus-within` layer too. A `Dialog` with no buttons, and a `Form` with no
  fields and no buttons, throw when drawn: they could never take focus.
- `Palette`: the field keeps focus and the list draws its cursor with `drawFocused`. No palette
  command takes `left`, `right`, `home` or `end`, so they reach the field.
- A palette that picks several: `enter` with nothing ticked and nothing toggled since it opened
  picks the row under the cursor and confirms; once anything was toggled, `enter` confirms what is
  ticked, even nothing, so a list can still be emptied. Its `leading` are the items picked as it
  opens, listed first; the palette reads them once, so no row moves while the user toggles.
- `TextArea` is given a value through `setText()` only when it differs from its text, and reports
  only a change of it.
- `TextEditor` holds its own text: it is given the text it opens with, and its text is read only on
  save and close, so a key costs the same on a 1 MB page (the budget in
  `bench/tui/docs/editor.test.tsx`) as on a short one. Nothing reads it on each key. A text area
  shows escape sequences as plain characters (row W4 of `docs/opentui-notes.md`), so an editor's
  text is never stripped: it saves what it was given.
- `Canvas` (`canvas.tsx`, element `kit-canvas`) copies a `CellPicture` from `src/core/picture.ts`
  into a frame buffer, its tokens resolved in the theme. It copies characters as they are, so a picture
  strips escape sequences from stored text where it is made, as `planPicture()` does. Once laid
  out, it calls its painter with its size on a resize, a new painter or a new theme, and at no
  other time, so a painter that draws other state is a new function; before its first layout it
  calls none, since its buffer has a placeholder size. Laid out with no room, it keeps its last buffer:
  a frame buffer cannot be empty.
- `SaveMark` is the one animation: it ticks on the renderer's animation clock
  (`useAnimationTick`) only while it spins, so manual-clock tests drive it. A spinner draws state
  it already holds; it reloads nothing, so it is no timer in the sense of the refresh rule.
- Components draw with `useColours()` and `useIcons()` from `src/tui/theme.tsx`, never a colour of
  their own; `tests/tui/theme.test.tsx` and `tests/tui/widgets/widget-colours.test.tsx` walk every
  theme, and the latter's snapshot names the token each widget part draws in.

## Editing keys and clipboard

- A text field is OpenTUI's `<input>` or `<textarea>` with `useTextField("input" | "textarea",
  active?)` from `src/tui/editing/field.tsx`: put its `ref` and `keyBindings` on the element. The
  hook registers the `field:text` layer on that field, so copy, cut and paste run while it has focus.
  It also makes the field's line and text moves drop a selection and move from the cursor (row K12
  of `docs/opentui-notes.md`); a field made without it keeps OpenTUI's collapse.
- The family is `editingFamily()` in `keys.ts`: the user setting `editingKeys`, where `platform` is
  mac on macOS and pc elsewhere. `runTui()` reads it once at start. `fieldKeyBindings(family, kind)`
  is a field's `keyBindings`, merged over OpenTUI's defaults, so it holds only what differs; the mac
  family is OpenTUI's defaults with no override.
- The clipboard is an `AppClipboard` (`clipboard.ts`) in the `CommandContext`. The host service
  starts at the first local copy or paste and is disposed after `renderer.closed`. When the adapter
  reports `remote`, a copy goes to the terminal (OSC 52) alone, no read is made, and the host service
  never starts.
- `field.paste` reads the clipboard and hands the text to the field's `handlePaste()`, so an input
  drops the newlines; if the field lost focus while the read ran, the text goes nowhere. On a
  remote session, or when the read fails, the notice says to use the terminal's paste key.
- On Linux with no usable host clipboard (no display, or no Wayland or X11 client library, as in a
  Docker sandbox), OpenTUI's host service reports `unsupported`: a copy still goes by OSC 52, and
  `field.paste` gets the failed-read notice.
- `SelectionClipboard` copies a mouse selection on release. OpenTUI reports a selection only when it
  ends, not when a click or `clearSelection()` clears it, so the `page:selection` layer's matcher
  checks on each frame whether there is selected text.
- By hand: `bun scripts/try-fields.tsx [mac|pc]`; it uses the real system clipboard.

## App state

- `createAppStore({ log, env })` in `src/tui/state/app-state.ts` is the one state object, outside
  React: `getState()`, `subscribe()` and `actions`. A change replaces the state object, so a
  component reads it with `useSyncExternalStore(app.subscribe, app.getState)`. **A key handler or
  command reads `app.getState()` at the moment it runs**, never a value from its render.
- The state holds no copy of the data beside the service's: a write action calls the service and
  puts the record the service returns into the state. Service calls run one at a time, so a read
  cannot land after a later write. An action that depends on the current state (a status change, a
  ticket or status move) finds it when its turn in the queue comes, so actions sent in a row each
  see the one before.
- It holds the open project, what the start page offers, the screen stack (each screen with an `id`
  and a `kind`; a ticket's detail and form also have a `ticketId`, a page's view and editor a
  `pageId`, a milestone's screen a `milestoneId`, the plan form a `planId`, a plan's screen a `planId` and
  what it shows, `planView`), the notice line, `readOnly`, the look, the
  Tickets page's view and selection, the table's and the backlog's sorts, the filter every Tickets view applies, the
  Docs page's filter, selection and closed folders, the Inbox's filters, sort and selection, the Milestones page's filter and selection with the
  milestone screen's, and the Plans page's filter and selection. Nothing about the interface is written to disk
  but the closed folders (see The Docs page).
- `refresh()` reads everything the state holds again through the service. Nothing else reloads it:
  no polling, no timer, no file watcher.
- A manual refresh marks what changed against what the state already knew (`refreshChanges`, from
  `src/tui/state/refresh-changes.ts`): what the TUI wrote or read since the last refresh is known.
  So a write that adds or removes a page-thread comment or a ticket comment updates the known
  comment ids or counts in `app-state.ts`, or the next refresh marks the TUI's own work.
- The project's milestones carry counts that follow the tickets, so they are read with them: on
  open, on refresh, and after every write that changes tickets. Such a write reads the milestones
  after its work, in its turn, and puts them in the state in the same change as the tickets:
  through `ticketWrite()`, `ticketWriteNow()` or `ticketSave()`, or in its own read, as
  `renameStatus()` and `readTicket()` do. A rank move changes no ticket's milestone or status and
  reads none. An action that writes milestones reads them again in its own turn, with the tickets
  when it changes any, as a rename or a delete does.
- Every read and write starts with `checkProjectSchema()`. When the open project's database has
  another stamp, the state turns read-only: every later write is refused before it reaches the
  service, with a notice. A refresh keeps it read-only; only a successful load of another project
  clears it.
- A failed call becomes the notice and one `tui.error` line through `logError()`: a `HacopaError`
  shows its message and logs its `code`, never the message; any other error shows a notice that
  points to the log file. A write that fails or is refused returns `undefined`. The exceptions are
  the settings writes and the ticket, milestone and plan forms' saves, which resolve to the
  refusal's message (or `{ refused }`) for the screen to show under its field or, on a `conflict`,
  to ask about, and the page editor's save, which resolves to `{ refused }` on a `conflict` for the
  editor to ask about; those are logged as `tui.error` with no notice.
- Every change that puts the project into the state closes the details of tickets, the views of
  pages (`doc` screens) and the screens of milestones and plans it no longer holds, wherever they
  stand on the stack, with the notice `#N was deleted`, `page "Name" was deleted`, `milestone
  "Name" was deleted` or `plan "Name" was deleted`. A `description` overlay closes with the plan
  (`planId`) or the milestone (`milestoneId`) it shows. Loading another project closes every one of
  them, with no notice.
- The look (theme and icons) is read at creation, on `load()` and on `refresh()`. A theme name no
  theme has gives dark and a notice; a settings file that does not read gives the defaults and its
  message as the notice. A problem is shown and logged once, not again on a refresh while it lasts.
- Every action that puts the project's tickets into the state keeps the selection on its ticket;
  when it is gone, the selection moves to the next ticket in rank order still there, else the
  previous one (`selectionAfter()`). `selectionAfterChange()` in `ticket-selection.ts` is the rule
  for a status change or delete, applied in the same change as the write so a view never draws the
  in-between selection.
- `open(project)` runs in the queue like every service call: it opens the project, loads it and
  shows its startup page; the one open before it is closed only after the new one has loaded. A
  handle that does not load is closed at once.

## The shell and the screen stack

- The root frame draws no border: the terminal window is the frame. It is a column: the header (two
  rows, the tabs and the rule under them, across the whole width), then the page area, the notice
  line and the footer with one cell of gutter on each side, so a page draws no gutter of its own at
  its edges. The page area grows (`flexGrow: 1, flexBasis: 0`); the notice line and the footer are
  one row each with `flexShrink: 0`.
- A page's views (the Tickets page's, the Inbox's filters) are tabs in the header, from the page's
  `views` in its `ScreenSet` entry; the page draws no tab row of its own.
- Every page with a list draws `FilterBar` over it, and builds its commands with `filterCommands()`
  and its control with `filterControl()` (`src/tui/commands/filter-commands.ts`): `/` and `escape`
  in a `within` layer on the list's box, `escape`, `up` and `down` in one on the field's box.
  Command ids come from `filterCommandNames(prefix, noun)`; the Tickets page names its own
  (`ticket-table.*`), which never change either.
- A write that selects a record the page's filter hides (a new, renamed or moved milestone, plan,
  page or folder, a page opened as a target) clears the filter, so the selection is always in sight.
- A screen pushed over a page keeps the tab of the nearest page under it marked, and the header
  names it where the views would be (`screenName()` in `src/tui/shell/screen-names.ts`): its
  page, milestone or plan, else its title. A ticket's detail gets no name there. A screen that is
  no part of the page under it, as the settings, is `apart` in its `ScreenSet` entry, and lights no
  tab while it is on top.
- Components reach the app state through the app slot (`src/tui/shell/app-slot.tsx`): it is empty
  for the first frame and filled once the state opens.
- `ScreenSet` in `src/tui/shell/screens.tsx` maps each screen kind to a title, its command layer and
  its component. A `page:` layer makes it a page, drawn over the whole page area; an `overlay:`
  layer makes it an overlay, whose component places its own box. A new kind is an entry in
  `APP_SCREENS` and in `ScreenKind`.
- The stack keeps every screen mounted, so a covered screen keeps its React state; pages below the
  top are hidden with `visible={false}`. The page area and each screen clip what they draw.
- Each screen's layer is active only while the screen is on top. `useScreen()` gives a screen its
  place: `isTop` and `active`, the matcher to pass as `enabled` to bindings of its own. A screen
  gives a field focus only while `isTop`. A `useKeyboard` listener is no layer: in a covered screen
  it still sees every key, so it acts only while its screen is on top.
- Dialogs (`src/tui/shell/dialogs.tsx`: `confirm`, `choose`, `ask`, `askWith`, `askForm`) push a
  screen of the kind `dialog`. The app state holds only the screen; what the dialog shows and its
  promise are held by a host beside the state, by screen id. A dialog that leaves the stack any
  other way, as when `showPage()` drops it, answers as cancelled.
- The notice line clears on the next key press, through a keymap `key` intercept that runs before
  the key's command, so a notice that command shows stays.
- The palette lists the commands, and once a query is typed the project's tickets (by `#id` and
  title), pages, milestones and plans too, all through `rankMatches()`, the best `MOST_MATCHES`
  of them: drawing every ticket's row costs a frame per key, which `bench/tui/shell/palette.test.tsx` checks. Its `enter` closes it and
  runs the chosen command's handler, or opens the chosen thing, once the palette has unmounted (from its effect's cleanup), so the command acts on the screen that was under it, with
  focus back on the widget that had it. Closing blurs the palette's field first: a removed field
  keeps focus until the renderer destroys it, which comes after the effects.
- Help and the palette list the commands of the layers active as the screen opens, before it covers
  the screen below; the `UNLISTED` layers (the palette's, help's and `field:text`) are left out.
  Help also leaves out a command whose every key a higher layer took, since no key runs it from
  there; the palette lists it still, as it runs a command without its key.

## The Tickets page

- The page's view and selected ticket are the app state's `ticketsPage`; they last while the
  project stays open, through a view switch, another page and a refresh. Neither is written to disk.
- Each view takes `TicketViewProps` (`src/tui/tickets/view.ts`) and draws its own list from the
  selectors in `src/tui/state/tickets.ts`, which are pure and keep rank order. A view's cursor is
  `cursorTicket()`: the selected ticket when the view holds it, else the next one at or after it in
  rank order, else the last. A view whose list does not hold the selection leaves it alone until the
  user moves.
- Views draw only what is on screen, so a 4,000-ticket project stays fast; the benches in `bench/tui/`
  enforce the budgets.
- The project setting `hideDoneAfterDays` hides a ticket in a `complete` status whose `updated` is
  older than that many days from the Tickets page and the ticket pickers; the CLI, the palette, a
  ticket's detail, the milestones and the plans still show it. The cut-off is `hideDoneBefore` in the project's
  state, worked out when the project is read (open, refresh) and when the setting changes, never on
  a clock, so a ticket passing it while the TUI is open stays until a refresh. Every Tickets view
  and the selection rules read the project through `onShow()` (`ticket-selection.ts`), never
  `project.tickets` alone. The selection is never a hidden ticket: `selectTicket()` and every change
  that puts the project into the state hand it on with `shownSelection()`, so a view's cursor is
  always the selection. A picker still lists a hidden ticket that is picked as it opens.
- A board card with a milestone is a line taller than one without, so `board-layout.ts` counts a
  column's room in lines (`cardRoom()`, `cardsFrom()`, `clampTop()`, `revealCard()`), never in
  cards of one height. A page move steps by the cards shown in the cursor's column; a sideways move
  lands on the card on the cursor's screen line (`cardLine()`, `cardAtLine()`). The scroll reveals
  the cursor again when the lines through its card change (`linesThrough()`), as when a card at or
  above it gains or loses a milestone, but not after a wheel scroll.
- A board column shows a scrollbar only while its cards overflow at the board's card width; its
  cards are then narrower by the bar and its cell (`columnTitleWidth()`), so a column that fits keeps
  the full width. The bar counts cards, not lines: it runs from the first card to the last top
  (`clampTop()`), and a click or a drag sets the column's first card and moves no cursor.
- The ticket detail draws the description with a `readOnly` reader. Its `ReaderData` comes from
  `useDescriptionData()` (`src/tui/tickets/description-data.ts`): the app store, the state's project
  and the link openers of `readerLinks()`, and nothing that writes (no `pageId`, `body`, `save` or
  `tick`), so a block that needs those must draw without them in a description.
- The detail and its form have two layouts, split at `WIDE_TICKET_COLUMNS`. The detail keeps its
  reader at one place in the tree in both, so a resize keeps the scroll and the focused stop.
- In the detail, the reader's `tab` and `shift+tab` walk its stops and pass the key on past the last
  or the first; `ticket.next-part` then cycles focus across the description, the tickets it needs,
  the tickets it blocks, the comments and the composer, each only while it shows, landing on the
  description's first or last stop on screen according to the key's step, as `docs.switch-part`
  does. With the description alone the key goes nowhere.
- Ticket comments are read through `service/comments.ts` when `pushTicket()` opens a detail and
  again on `refresh()`. Comment bodies are laid out read-only with `layoutPage()` and drawn
  as `MarkdownLine` rows (no nested `<Reader>`). The composer is the field layer
  `field:ticket-comment-composer`, and the Comments section's keys are `field:ticket-comments`.

## The Docs page

- The project state holds every folder and page, archived ones included, so links, open targets and
  the deleted-page checks see them all. The Docs page's `view` (`live` or `archived`, its header
  tabs) picks what the tree lists through `docsView()`: the live rows, or the archived rows with the
  live folders that hold them; there the tree draws the archived folders muted and the live ones in
  their colour. Every selector that takes the `DocsPageState` applies the view itself; one that
  takes only data is given `docsView()`'s result where the tree's rows matter, as the folder counts.
  A selection a write or a target makes turns the view to the one that shows it
  (`docsPageSelecting()`). A row an archive takes out of the view on show hands the selection on as
  a deleted one does; an unarchive selects its row, so the view turns to Live. The selection of the view not on show is `kept`, so a
  switch goes back to where that view's tree was (`docsPageOn()`). The closed folders are shared by
  both views.
- An archived page is read-only in the TUI: its edit, comment, reply, resolve and delete-thread
  commands and its tasks' ticks are off, and its title says `(archived)`. In the archived view no
  page or folder is created, and an archived row is not renamed or moved. The palette, the Inbox
  and its counter leave archived pages out.
- The selection and the closed folders are the app state's `docsPage`; they last while the project
  stays open, through another page and a refresh. Every folder not in `closed` is open, so a new
  folder starts open. The selection is not written to disk. The closed folders are the folders'
  `collapsed` column: opening the project starts `closed` from it, and every folder the tree opens
  or closes, by a key, a click, a page opened as a target or a write that reveals a row, is written
  back through `setFoldersCollapsed()` on the write queue, which quitting waits for (`settled()`).
  A read-only state skips the write. A refresh keeps the state's `closed`, which the writes keep
  equal to the column.
- The selection is always a row the tree shows, or null when it shows none. Every change that puts
  the folders and pages into the state goes through `docsPageAfter()` (`src/tui/state/docs.ts`): a
  row a closed folder hides is shown on that folder, and a row that is gone hands the selection to
  the next row the tree showed, else the previous one. A row a write makes or moves becomes the
  selection, and the folders above it open.
- The state holds the folders and the pages without bodies; a write reads both lists again, since a
  move or a delete changes paths and counts. A body is read through the service when its page is
  shown (`selectDoc()`, `pushDoc()`) and again on refresh, and is skipped when the page is no longer
  on show by its turn in the queue. Only the bodies on show are kept, and a write keeps the body and
  etag it returns, so a later write checks the right etag. A component never reads a body itself.
- The filter matches a page's or a folder's path, so a folder that matches shows all it holds, and
  shows the folders above every row it keeps. While it is on, the tree draws those folders open
  whatever `closed` says, and the tree's `keepOpen` makes `left` go up rather than close one, so
  the filter writes no `collapsed`. A selection the filter shows stays; the rows the filter shows stand in for the tree's
  in `docsPageAfter()`, and a query that does not match the selection itself (a folder shown only
  for what it holds included) selects its first page. Clearing the filter opens the folders above
  the selection, as a page opened as a target does.
- Folder and page ids overlap, so the tree's keys are `f<id>` and `p<id>`.
- A folder is created by its path, which `createFolder` splits at `/`: the name is checked with
  `checkFolderName()` first, and the parent's path is read by its id in the same queued call.
- The tree draws only the rows on screen; `bench/tui/docs/docs.test.tsx` enforces the budgets on the
  1,000-page fixture.
- The editor (`doc-editor`) takes the body the state holds when it opens, or the first one read
  after, once. It saves against that body's etag, and then against the one each save returns; a
  refresh never replaces its text. Unlike a `doc` view, it stays on the stack when its page is gone,
  so the typed text is kept and the save says why it failed.
- A rename or a move of a page or a folder counts the links it left pointing nowhere in its own
  queued turn (`pathChange()`): the page paths the store holds just before the write, not the
  state's, against those just after give the paths no page is at now, and only when there are any
  does one `readAllPages()` read give the bodies: links in any body, the moved page's included, to
  one of those paths. Only a body holding `[[` is parsed, and a rename that only changes case reads
  no body. With none the write adds no notice; when the count fails the write stays done and the
  failure is the notice, unless the write was refused.
- The save's notice and the reader's line above the page count the problems with `problemsOf()` in
  `src/tui/state/doc-editor.ts`, backed by `checkPage()`: the parser's problems, what the block
  specs refuse, unknown statuses and milestones on ticket blocks, unknown plans, and links to no
  page or no ticket. Every reader's check is given the state's plans with its statuses and
  milestones.
- The open-thread counts and the threads of the pages on show are read with the bodies: on open,
  when a page is shown, after every docs or thread write and on `refresh()`. A thread write that
  finds its thread gone drops it from the state. `pushDoc(id, { threadId })` opens a `doc` screen
  with that thread active and revealed.
- The thread keys' layer, `field:page-threads`, is `within` on `PageView` and off while a comment
  box is open, so typed letters reach the box; its handlers read the threads from the app state as
  they run.

## The Inbox

- The state holds every inbox item from open on, so the Inbox's tab can count the unread ones. The
  items are read again on refresh, when the Inbox is shown and after every docs write (a delete
  takes items with it and an archive hides them); a thread, ticket comment or ticket delete drops
  its items from the state without a read.
- An item is read when the TUI shows its comment: the page view with its thread active in the panel,
  or the ticket's detail with its comments read, either on the screen on top; a covered screen
  stays mounted and reads nothing. Both call `readInbox()` from an effect, which writes only when
  the state holds an unread item there, checked again in its turn in the queue, and never while
  read-only. This is the one write the TUI makes from viewing alone; showing a row in the Inbox
  reads nothing.
- `pushDoc()` with a thread drops the page's held threads when they lack it, or the view would
  drop the thread before the page's read brings it. `inbox.open` refreshes first when the state
  lacks the item's ticket or page, which an agent may have made since.
- No CLI command marks an item; agents only flag and list. The TUI writes no flag: a comment
  written in it never reaches the Inbox.

## The Milestones page

- A ticket names its milestone, and the milestone screen finds its tickets by that name, so the
  state's tickets and milestones must agree on names. Any write that reads the milestones, a ticket
  write through `withMilestones()` included, reads the tickets too when the list shows a milestone
  renamed or deleted since the state's was read (`ticketsAfter()`).
- Under a filter, `shift+up` and `shift+down` pass the next milestone the filter shows, found in
  the move's own turn, so the milestone moves past one in sight.
- A milestone action writes by the milestone's id. One deleted elsewhere is read away, with the
  tickets, before its failure is the notice, which names it as the state held it.
- The edit form saves its fields in one write (`updateMilestone`) against the etag of the record
  it opened on, so a change elsewhere is a `conflict` even when the form changed another field
  only, and a refused field writes none. The conflict asks as the ticket form
  does; Reload and Overwrite read the milestones and the tickets again first, and Reload opens the
  form again on the fresh values through `AskedForm.reload()`.

## The Plans page

- A plan's counts and `missing` follow the tickets and the milestones its filter names, and a
  milestone rename rewrites filters, so the plans are read wherever the milestones are: on open, on
  refresh, in `withMilestones()` after every ticket write, and after every milestone write.
- A plan action writes by the plan's id, as a milestone action does. One deleted elsewhere is read
  away before its failure is the notice; a filter refused for naming what the project lacks reads
  the tickets, the milestones and the plans again, so the state shows them as they are.
- The plan form's filter is a text area of `FILTER_ROWS` rows, sent as typed; a `plan-filter`
  refusal shows under it. After Overwrite the form sends its own filter text, so a milestone it
  names that was renamed elsewhere since is refused, and the user sees the new name on the plan.

## The plan view

- `pushPlan(id)` opens a plan's screen from anywhere. What it shows (the selected card, whether it
  is traced, the density, the pan, the wheel's part of a cell and the canvas's size) is the
  screen's `planView`, changed only by `setPlanView()`. A command computes the next one with the
  pure moves of `src/tui/state/plan-view.ts` from the state as it runs.
- `pushMilestonePlan(id)` opens a plan screen with a `milestoneId` and no `planId`: the plan of
  that milestone's tickets, which nothing stores. `milestonePlan()` makes its filter, naming the
  milestone, once per milestone record, so the layout is kept as a stored plan's is; the screen
  closes with its milestone, and offers no edit or remove, which need a stored plan. Its `d` shows
  the milestone's description, as the milestone screen's does.
- The screen reads no plan contents of its own: `planGraphOf()` lays the plan out with
  `planInput()` over the state's tickets, which is what `getPlan` reads, so every read that puts
  the tickets or the plans into the state draws the plan again.
- The layout is kept per tickets list and plan record, the geometry per layout and density, and the
  routes per geometry, so a move or a trace lays out, measures and routes nothing. A painter that
  calls `cellGeometry`, `fitDensity` or `routeEdges` itself loses this; `fitDensity` measures
  through `geometryOf` there. `planPicture()` rasterizes the edges into the view's cells only: a
  buffer the size of the whole plan grows with the square of its tickets.
- The canvas's size reaches `planView` from the painter, since a pan, a zoom and the card a move
  brings into sight are clamped to the size last drawn. Each paint also clamps the stored pan to the
  plan as laid out then, since a write or a refresh can shrink it with no resize, and a click and a
  pan start from the pan as drawn. A `null` density is the one that fits that size.
- The wheel sums each event's part of a cell and pans by the whole cells of the sum; no timer
  gathers a burst.
- `x` writes one plan update against the etag of the record the view drew, its filter rewritten by
  `filterWithout()` to leave the ticket out; a `conflict`, or a `plan-filter` refusal naming the id
  (the ticket was deleted elsewhere), reads the tickets, the milestones and the plans again and
  writes nothing.
- The header shows, between the plan's name and the legend, the warning `missingText()` gives for a
  stored plan whose filter names what the project lacks; the name keeps `NAME_MIN` columns.

## The diagram view

- `pushDiagram(pageId, index)` opens a page's diagram from anywhere, and `openDiagram(index)` of
  `usePageData()` opens one of the reader's page. A diagram is named by its index among the page's
  mermaid fences ("The fence index" in `docs/diagrams.md`), so the screen holds the page and the
  index, never the source.
- The screen reads its page's body from the state: its `pageId` puts the page on show, so the body
  is read as it opens when the state lacks it, and on every refresh; a read that finds the page
  gone reads the folders and pages again, so the screen closes. Every change that puts the
  project into the state closes a `diagram` screen and its `diagram-source` overlay when the page is
  gone, with `page "Name" was deleted`, or when the fence at its index is no drawn diagram in the
  body held, with `the diagram is gone from page "Name"`; `pushDiagram()` then pushes nothing.
- What it shows (the focus, the pan, the wheel's part of a cell and the canvas's size) is the
  screen's `diagramView`, changed only by `setDiagramView()`.
  A command computes the next one with the pure moves of `src/tui/state/diagram-view.ts` from the
  state as it runs. The focus is a box's or an edge's id, and one the scene does not hold counts as
  none, so a write that keeps the id keeps the focus.
- A page's fences are kept by the body's text, not by object: a refresh reads a new string for a
  page that did not change. Each fence's diagram is kept with the fence and by its source for a
  page read again. Highlights and bounds are kept per scene. So a move or a pan parses, lays out
  and routes nothing; a painter that calls `diagramOf()` itself loses this. The edge grid is the
  window's, made by `diagramPicture()` on each paint.
- The pan is kept inside `sceneBounds()` at the size last drawn, which reaches `diagramView` from
  the painter; each paint also clamps the stored pan, as the plan view's does. `diagramView.top`
  pans the rows under a sequence diagram's participants, so a focused participant comes into sight
  sideways only. Panned down, the row under them is a divider, and edges where the scene continues
  draw overflow cues (`diagramCues()`): `focusUnder()` finds nothing on a cue or divider, and a
  focus brought into sight lands clear of them.
- A sequence diagram (`navigation: "messages"`) walks its messages with `up` and `down` and its
  participants with `left` and `right`. From a focused edge, an arrow goes to its end that way.
- A mind map's collapsed nodes are `diagramView.collapsed`, by node id, so they last while the
  screen does and nothing writes them. Every reader of the screen's scene takes it from
  `shownDiagram()`, whose scene is `viewScene()`: the diagram's own when nothing is collapsed, else
  the map laid out again, kept per collapsed set. A painter or command that reads `drawn.scene`
  draws the map with every node open.
- The zoom level is `diagramView.level`: a level of `ZOOM_LEVELS` for the diagram's kind, `full`
  in a new view, or null (after `0`) for the most detailed one whose scene fits the canvas, else
  the one least past it. Fitting needs
  the size, so the painter takes its scene from `viewScene(drawn, view, size)` at the size it
  paints, never from `shownDiagram()`, whose scene is at the size last drawn. Each level's diagram
  is laid out once and kept with the full one (`levelDiagram()`), and `drawnDiagram()` gives one
  object per kept fence, which the painter's memo depends on. A level kept from before an edit
  changed the fence's kind counts as null. A zoom keeps the focus (or, with nothing focused, the
  box nearest the middle of the canvas) at the same place on screen, then clamps the pan, as a
  collapse does. Every level holds the same box and edge ids ("Zoom levels" in
  `docs/diagrams.md`).
- A collapse or expand (`toggledNode()`, `collapsedAll()`, `expandedAll()`) moves the focus to the
  nearest node still shown and pans by as much as that node (or, with nothing focused, the root)
  moved, so it stays where it was on screen; the pan is then clamped and the focus brought into
  sight. Collapse-all collapses every node with children but the root. A click on a hidden-count
  marker toggles its node; a click on the focused node toggles it.

## The reader

- `src/tui/widgets/markdown/` draws a page; OpenTUI's `<markdown>` is never used, which the
  architecture test checks. `layout.ts` is pure: a parsed page and a width give lines of runs, each
  run text with a `RunStyle` of theme tokens. The `Reader` parses its `body` once per body and keeps
  the layout per width, so a scroll lays nothing out. The scrollbar's column is kept while the bar
  hides, so the page's width never waits on it.
- The reader's state is its `ReaderModel`, outside React: the first line on screen, the focused stop
  and the blocks' `ViewState`. Its rows are `kit-page-line` renderables, one a terminal row, that
  draw the model's line for their row on every layout and every model change; a scroll or a resize
  renders nothing in React. A hidden reader's zero width is ignored, so a covered reader comes back
  as it was. A new page wants a new reader: `PageView` keys it by page id.
- A `:::` or `::` block is one entry in `BLOCK_SPECS` (`src/core/markdown/block-specs.ts`) and one
  in `BLOCK_VIEWS` (`views.ts`), by name; no other file names it. A view's `layout(node, context)`
  returns lines and stops, its stop lines counted from its own first line; `context.nodes()` lays
  out its children, and `prefixed()` and `stacked()` put lines before or below others and move
  their stops. A block with no view draws its children, or its line as written.
- A fenced code block's language, in lower case, names its entry in `FENCE_VIEWS` (`views.ts`),
  which the layout asks before it draws the block as code. A fence view's `layout(fence, context)`
  returns lines and stops as a block view's does, or nothing, and the block draws as code;
  `fence.code(width)` is the block drawn as code, with its segments, for a view that shows the text
  too. Its `reveal(key)` gives the view state that draws the block's text, which revealing a thread
  anchored in it sets.
- The markdown the layout draws itself takes stops through `MARKDOWN_STOPS` (`views.ts`), one hook a
  kind: `task` gives a task item's stop its actions, or none for no stop; the stop covers the box
  and the item's text. A new kind of stop adds its hook there.
- `link` gives a wiki link's colour, the text it draws after its own (a ticket's title, which belongs
  to no segment) and its stop's actions. The layout gives each link token a style object of its own
  and finds the link's cells on the block's finished lines by that object, so a link that wraps, or
  is cut in a table cell, is still one stop; one that wraps has `spans`, its columns on each line.
  `cutRuns()` gives the `…` the style of the run it cuts only when some of that run shows, so a
  link's stop never takes in a `…` that cuts the text after it.
  A view that moves stops sideways uses `shiftedStop()`, which moves each line of a stop with
  `spans` by its own shift.
- A stop inside another, as a link in a task item, comes after it: `tab` reaches the task first, and
  a click goes to the last stop that covers the cell.
- A link's look reads `context.data.project`, through path and id maps built once per list, so a
  reader given no project draws its links in `accent` with no stop. Its actions call
  `ReaderData.openPage` and `openTicket` (`src/tui/docs/reader-links.ts`), which find the target in
  the state as they run and push the `doc` screen or the ticket's detail over the top screen, or
  say in the notice that it is gone; the plan block's stop calls `openPlan` the same way. Any reader
  that opens links is given all three.
- The plan block lays its plan out with `planGraphOf()` and the geometry and routes of
  `src/tui/state/plan-view.ts` over `context.data.project`, so it shares the plan view's caches and
  lays out nothing when the page is laid out again for a write that leaves the plan as it was.
- The diagram view (`diagram-block.ts`) keeps a fence's scenes on its parsed block and by its source
  for the last few sources, and the lines on each scene for the last width and icon set drawn, so a page laid
  out again, or parsed again after a write, lays out and routes nothing for a fence left as it was.
  Its caption's `act` and `click` call `ReaderData.openDiagram` with the fence's index in
  `mermaidFences()`; a reader given no `openDiagram` gives the caption no stop.
- What a view keeps while the reader stays mounted (an open tab) goes through `context.state`,
  keyed by block id; `set()` lays the page out again.
- A view lays out only what shows, so content in a closed expander or a tab not shown has no stops.
  A view that hides content keeps to this, and a later stop that must reach hidden content opens
  its block through `context.state`.
- A reader given `fitRows` is as tall as its page needs, up to that many rows. Only the model knows
  the page's lines, once its slots have a width, so the reader takes its height from the model's
  change callback: it fits one frame after its first layout, and its parent's measured room one
  frame before that. Until it fits it is laid out out of the flow at opacity 0, so no frame draws
  it, or pushes what follows it, at a height it will not keep.
- `context.readOnly` is the reader's `readOnly`, as a ticket's description sets it: a stop that
  writes the page is left out there, as the task hook leaves out the task's stop.
- A tick goes through `ReaderData.tick` to the app state's `tickTask()` with the etag of the body on
  screen as the key runs. In its turn in the queue it toggles the body the state holds and writes
  against that body's etag, so ticks in a row each see the one before; a body read again since, by
  a conflict or a refresh, is not the one the user ticked, and the tick writes nothing. A conflict
  writes nothing and reads the page again.
- `context.data` is the page's `ReaderData`: on the Docs page and the `doc` screen, `PageView` gives
  it from `usePageData()` (`src/tui/docs/reader-data.ts`): the app store, the project the page was
  laid out from (its handle, tickets, statuses, milestones and pages), the page's id, `body()` with
  the body and etag the state holds now, and `save(body)`, which writes through the service against
  that etag and puts the saved body in the state. It is a new object only when the state's project is, so a
  write or a refresh lays the page out again. A stop's action reads the state when it runs, never a
  value from the layout. A block that needs something more adds its field to `ReaderData` by
  declaration merging, in its own file, and to `usePageData()`.
- A run that draws a segment's text has the segment's key (as `segmentsOf()` gives it) and the
  column in that segment's text where it starts; inside a run a cell is a column. A drawn row's
  `runs` and `segmentAt()` turn a selection's columns on the row back into a segment and a column.
  Marks, bars and padding have no segment. A new block keeps this for every run of page text.
- A stop is a `Stop` in the layout: a stable `key`, its lines and columns in display cells, and
  `actions` by name. `tab` and `shift+tab` (`reader.next-stop`, `reader.previous-stop`) walk the
  stops on screen and return `false` past the first or the last, so the key goes on, and the Docs
  page's `docs.switch-part` takes both to the tree. The reader's `entry` (1 or -1) puts focus on its
  first or last stop on screen as it takes focus, or none when none is on screen. The model holds it
  until the page is laid out with its body, since a key can move focus to a page not yet read; a
  walk, a click or losing focus drops it. The Docs page gives the step of the `tab` or `shift+tab`
  that moved focus to the page. `enter` runs `act`, a click inside the page's rows
  `click` with where it landed. A focused stop scrolled off screen keeps focus but takes no key
  until it is back on screen. A block that needs another key adds a command made with
  `stopCommand()` to `APP_COMMANDS`, and its stops an action of that name.
- The reader's commands' `available` checks read its model, so the model calls
  `notifyAvailability()` when what they would answer changes: a stop comes on or off screen,
  another takes focus, keyboard select mode toggles, or a mouse selection starts or clears.
- Thread highlights, keyboard selection and the keyboard caret are painted per visible slot in
  `ReaderModel.lineAt()` through `splitTokens()`, keeping `PageLayout` untouched so moving the
  caret or changing `activeThreadId` lays nothing out; `segmentsOf()` is computed lazily. Revealing
  a thread walks the parsed page's container ancestors to open any closed `details` or switch any
  inactive `tabs`, and sets the fence view's `reveal()` state when the anchor is in a fenced block,
  before scrolling the anchor into view. Keyboard select mode activates
  `field:reader-select` (and disables `field:rows` while active) so arrows and `escape` stay inside
  the reader; `v` and `c` are available only when `onComment` is provided.
- Code colours: a fence whose language `codeFiletype()` (`src/core/syntax.ts`) maps to a
  `CodeFiletype` is highlighted synchronously by `tokenizeCode()` (`src/core/syntax-highlight.ts`)
  on the first frame, cached per page in `ReaderModel`; any other fence, an unnamed one, an indented
  block, or a block past `MOST_HIGHLIGHTED_CHARS` draws plain. The layout takes the colours as an
  input, `code(filetype, text)`, with the text as `codeText()` gives it (sanitized, tabs made
  spaces); it paints the spans in `syntax*` tokens, with each run's segment and column as plain code
  has them.
