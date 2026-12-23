# Setting up VS Code for writing

VS Code is set up for writing code. Scribbler sets it up for writing prose, in
this project only: your other folders stay as they are, and a co-author or your
other computer gets the same setup with the project.

## The writing setup

**Create Project…** offers the setup, and **Scribbler: Set Up Writing
Environment…** starts it at any time. It asks for:

1. **Typeface**: Courier Prime (a typewriter face), iA Writer Duo S (monospaced,
   with wider m and w), Source Serif 4 (a book serif) or your own font.
2. **Size**: 16, 18 or 20 pixels.
3. **Layout**, each part on or off: line width and spacing, a quieter editor and
   window, Zen mode, saving when you leave the editor, wrapping on save with
   Prettier, and typewriter scrolling.
4. **Theme**: a [Scribbler Theme](https://theme.scribbler.md) (Paper, Soft or
   Carbon) or your own. If VS Code follows your system's light and dark mode,
   you pick one for each.
5. **Spelling language**, for Code Spell Checker.
6. **Recommended extensions**, which VS Code also offers to anyone else who
   opens the project.
7. **Install**: the extensions you picked that aren't on this computer yet.

Run it again to change your answers.

The theme, the quiet window and Zen mode need the project folder open on its
own, not in a workspace with several folders.

**Scribbler: Remove Writing Setup** takes the setup out again. Settings you
changed by hand, your word list in `cspell.json` and the extensions stay.

## Wrap width

Scribbles are wrapped at the project's wrap width: 76 columns in a new project.
Run **Scribbler: Set Wrap Width…** to change it.

[Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)
does the wrapping when you run **Format Document**, or on every save if you
chose that in the setup. Scribbler writes the width to `.editorconfig`, where
other editors can read it too. If you have a Prettier config of your own, it
needs `proseWrap: always` and no `printWidth`; Scribbler tells you when that
isn't so.

## Zen mode

**Scribbler: Toggle Zen Mode** (Cmd+K Z or Cmd+Alt+Z, Ctrl+K Z on Windows and
Linux) shows nothing but the page. The same keys, or Esc twice, take you back.

![A scene in Zen mode: the page centred in Courier Prime, with nothing beside it](images/zen.webp)

To start in Zen mode when the project opens, choose it in the setup or set
`scribbler.zen.onOpen` to `true` in the project's settings.

Enter and leave Zen mode with Scribbler's command or keys. With VS Code's own
menu, details such as the scrollbar are not hidden or put back.

## Typewriter scrolling

**Scribbler: Toggle Typewriter Scrolling** (Cmd+K T or Cmd+Alt+W, Ctrl+K T on
Windows and Linux) keeps the line you type on in the middle of the editor. The
space above the first line stays empty, so a new scribble starts in the middle
too.

The setting `scribbler.typewriter.default` says how the project opens:

- `off`, the default;
- `on`;
- `withZen`: on in Zen mode and off outside it.

## Fonts

A typeface shows only when it is installed on your computer. If it isn't,
Scribbler offers to download and install it, for your user account only. It
downloads nothing until you click **Download and Install**. Reload the window
afterwards.

**Scribbler: Change Font…** changes only the typeface: one of the three, or any
other font on your computer.

## Spelling and grammar

The setup uses Code Spell Checker, which is light and works in many languages.
It can flag a correct Dutch compound that isn't in its list. Two alternatives to
set up yourself:

- [LTeX+](https://ltex-plus.github.io/ltex-plus) also checks grammar, in Dutch
  and English among others. It is heavier.
- [Harper](https://writewithharper.com) checks English grammar only, fast and
  offline.
