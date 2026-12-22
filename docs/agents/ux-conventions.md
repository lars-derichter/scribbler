# UX conventions

The extension must feel native to VS Code and be usable without reading docs.
Follow the
[VS Code UX guidelines](https://code.visualstudio.com/api/ux-guidelines/overview).

## Commands

- Palette title: `Scribbler: <Verb> <Object>` in Title Case (VS Code style),
  e.g. `Scribbler: New Scribble`, `Scribbler: Create Save Point`.
- Every action is reachable from the palette. Tree actions also appear in the
  context menu; the two or three most frequent ones as inline icons.
- Hide commands where they make no sense with `when` clauses and
  `commandPalette` menu entries (`scribbler.hasProject`, `scribbler.git.ready`,
  `scribbler.activeEditorIsScribble`, ...). The context keys are listed in
  [../architecture.md](../architecture.md#commands-selection-and-context-keys).
- A title ends in `…` when the command asks for more before it acts
  (`New Scribble…`), not when it only confirms.
- Without an argument a command acts where the writer worked last: the visible
  outline selection or the active editor's scribble (`OutlineView.targets()`),
  never on a selection the writer cannot see. Context menus and outline keys
  keep their explicit outline targets.
- New commands that a writer should find early belong in the walkthrough
  (`contributes.walkthroughs`, `media/walkthrough/`).
- Keybindings only for frequent actions, scoped with `when` (e.g.
  `focusedView == scribbler.outline`). Check for conflicts with defaults, and
  add the key to [../keyboard-shortcuts.md](../keyboard-shortcuts.md).

## Messages and dialogs

- Sentence case, no exclamation marks, no "successfully".
- Errors say what happened and what to do, with action buttons where possible
  ("Open scribbler.yaml", "Revert"). Say `scribbler.yaml`, never "the manifest".
- Quote titles and names with single quotes: `Restored 'Start'`.
- Name scribbles by title, not by file name. When unsaved changes block an edit,
  offer `saveAction` (Save or Save All) from `notify.ts`.
- A message the writer must act on later is a notification, not a status bar
  text that disappears.
- Prefer recoverable actions over confirmation dialogs: deletion goes to Trash.
  Confirm only what is irreversible (empty trash, restore over unsaved work).
- Long operations (export, pandoc, pull) show progress via
  `window.withProgress`.
- Input boxes get a prompt, a placeholder, a sensible default value and
  validation messages.

## Views

- Empty states use `viewsWelcome` with buttons, never a blank view.
- Icons are codicons (`ThemeIcon`); colours are `ThemeColor` ids, never hex, so
  themes work.
- Tooltips use `MarkdownString`; descriptions stay short (word count, target). A
  screenreader never reads a `MarkdownString` tooltip, so tree items set
  `accessibilityInformation` with everything the icon and colour say.
- Respect the light, dark and high-contrast themes.

## Writing-specific

- Never lose text. Any operation that rewrites files (split, merge, composite
  save, restore) must either succeed completely or leave files untouched.
- Unsaved editors must be saved or explicitly handled before an operation
  touches their files.
- Terms in the UI: "scribble", "section", "project", "save point", "the Scroll"
  (for the composite view), "the Outline" (for the outline in the Scribbler
  sidebar; write "the Outline in the Scribbler sidebar" where VS Code's own
  Outline view could be meant). Use them consistently.
- "The Scroll" names the feature ("Open a chapter in the Scroll"); "a Scroll" or
  "this Scroll" is one open instance, since several can be open at once ("Open a
  Scroll first.", "This Scroll has unsaved changes").
