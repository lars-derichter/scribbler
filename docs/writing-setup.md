# Setting up VS Code for writing

VS Code is set up for writing code. Scribbler sets it up for writing prose, in
the project's own files, so other folders keep working as before.

## Wrap width

A project has a wrap width: the number of columns its scribbles are wrapped at.
It is `wrap` in `scribbler.yaml`, and a new project starts at 76. Run
**Scribbler: Set Wrap Width…** to change it.

Scribbler writes the width to the project's `.editorconfig`, as
`max_line_length` in a `[*.md]` section. It changes only that one value and
leaves the rest of the file alone. The file has no `root = true`, so an
`.editorconfig` in your home folder still applies to everything else.

[Prettier](https://prettier.io) reads `max_line_length` as its `printWidth`, so
the markdown formatter wraps scribbles at the project's width. Other editors
that read `.editorconfig` see the width too.

### Prettier and `proseWrap`

Prettier only rewraps prose when its `proseWrap` option is `always`. Its default
leaves line breaks as you typed them, and then the width does nothing.
`.editorconfig` can't set `proseWrap`, so:

- **No Prettier config:** when Prettier finds no config file for the project (in
  its folder or any folder above it), Create Project writes a `.prettierrc` that
  sets only `proseWrap: always`. The width still comes from `.editorconfig`.
- **A config of your own:** when there is one, Scribbler leaves it alone. If it
  doesn't set `proseWrap: always`, or sets a `printWidth` of its own (which wins
  over `.editorconfig`), Scribbler says so, with a button to open the file.

Prettier formats a scribble when you run **Format Document**, or on every save
with `editor.formatOnSave`. Both need the
[Prettier extension](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode).

## Zen mode

**Scribbler: Toggle Zen Mode** (Cmd+K Z, or Ctrl+K Z on Windows and Linux)
enters or leaves Zen mode, VS Code's view without side bars, panels and tabs. In
a Scribbler project the same keys and Esc Esc go through Scribbler. VS Code has
no command that only enters Zen, so Scribbler leaves it first and then toggles
it: the result is always what you asked for, even in a window VS Code reopened
in Zen.

While in Zen, Scribbler also hides the editor's scrollbar and its row of editor
buttons, in the project's settings: in Zen's centred layout the scrollbar would
stand beside the page instead of at the edge of the window. Leaving Zen through
Scribbler shows them again. Zen entered or left in another way (the View menu,
**View: Toggle Zen Mode**) is not something Scribbler can see: then they stay as
they were until you next toggle Zen through Scribbler.

To start in Zen when the project opens, set `scribbler.zen.onOpen` to `true` in
the project's settings. VS Code also reopens a window in Zen when you closed it
in Zen (`zenMode.restore`, on by default).

## Typewriter scrolling

**Scribbler: Toggle Typewriter Scrolling** (Cmd+K T, or Ctrl+K T) keeps the line
you type on in the middle of the editor, as on a typewriter. A click with the
mouse doesn't move the page; the arrow keys and typing do.

It is `editor.cursorSurroundingLines` at 999 for markdown, in the project's own
`.vscode/settings.json`, so it applies to scribbles in this project only and the
editor's own smooth scrolling does the work. Being a project setting, it is in
your save points too.

`scribbler.typewriter.default` says how typewriter scrolling starts when the
project opens:

- `off` (the default): off;
- `on`: on;
- `withZen`: on in Zen mode and off outside it. Toggling Zen through Scribbler
  switches typewriter scrolling with it.

When the project opens, Scribbler sets typewriter scrolling to its default, so
the state a save point holds never surprises you or a co-author.
