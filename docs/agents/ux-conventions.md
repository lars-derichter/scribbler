# UX conventions

The extension must feel native to VS Code and be usable without reading docs.
Follow the
[VS Code UX guidelines](https://code.visualstudio.com/api/ux-guidelines/overview).

## Commands

- Palette title: `Scribbles: <Verb> <Object>` in Title Case (VS Code style),
  e.g. `Scribbles: New Scribble`, `Scribbles: Create Save Point`.
- Every action is reachable from the palette. Tree actions also appear in the
  context menu; the two or three most frequent ones as inline icons.
- Hide commands where they make no sense with `when` clauses and
  `commandPalette` menu entries (`scribbles.hasProject`, `scribbles.git.ready`,
  `scribbles.activeEditorIsScribble`, ...). The context keys are listed in
  [../architecture.md](../architecture.md#commands-selection-and-context-keys).
- A title ends in `…` when the command asks for more before it acts
  (`New Scribble…`), not when it only confirms.
- Without an argument a command acts on the visible outline selection, else on
  the active editor's scribble (`OutlineView.targets()`), never on a selection
  the writer cannot see.
- New commands that a writer should find early belong in the walkthrough
  (`contributes.walkthroughs`, `media/walkthrough/`).
- Keybindings only for frequent actions, scoped with `when` (e.g.
  `focusedView == scribbles.outline`). Check for conflicts with defaults.

## Messages and dialogs

- Sentence case, no exclamation marks, no "successfully".
- Errors say what happened and what to do, with action buttons where possible
  ("Open scribbles.yaml", "Revert"). Say `scribbles.yaml`, never "the manifest".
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
- Terms in the UI: "scribble", "section", "project", "save point", "Scrivenings"
  (for the composite view). Use them consistently.
