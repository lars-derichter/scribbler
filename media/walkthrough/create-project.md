# Create a project

A Scribbler project is a folder with a small project file, `scribbler.yaml`, and
three section folders:

| Folder   | What goes in it                         |
| -------- | --------------------------------------- |
| `draft/` | The text you are writing                |
| `notes/` | Research, characters, ideas             |
| `trash/` | Deleted scribbles, ready to be restored |

Every scribble is one markdown file. The order and nesting live in
`scribbler.yaml`, so moving a scribble in the outline never moves the file.

Markdown files already in the folder stay where they are, outside the outline.
To turn them into scribbles, use **Import Markdown Folder…** instead.

Scribbler then offers to set VS Code up for writing in this project. **Skip** is
fine: the next step can do it later.
