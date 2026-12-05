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
  `commandPalette` menu entries.
- Keybindings only for frequent actions, scoped with `when` (e.g.
  `focusedView == scribbles.outline`). Check for conflicts with defaults.

## Messages and dialogs

- Sentence case, no exclamation marks, no "successfully".
- Errors say what happened and what to do, with action buttons where possible
  ("Open manifest", "Revert").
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
- Tooltips use `MarkdownString`; descriptions stay short (word count, target).
- Respect the light, dark and high-contrast themes.

## Writing-specific

- Never lose text. Any operation that rewrites files (split, merge, composite
  save, restore) must either succeed completely or leave files untouched.
- Unsaved editors must be saved or explicitly handled before an operation
  touches their files.
- Terms in the UI: "scribble", "section", "project", "save point", "Scrivenings"
  (for the composite view). Use them consistently.
