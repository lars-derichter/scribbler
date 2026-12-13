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
