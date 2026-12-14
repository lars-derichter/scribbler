# Setting up VS Code for writing

VS Code is set up for writing code. Scribbler sets it up for writing prose, in
the project's own files, so other folders keep working as before.

## The writing setup

**Create Project** asks, after the title, whether to set VS Code up for writing
in the project. **Skip** leaves VS Code as it is. **Set Up…** asks up to seven
short questions, and **Scribbler: Set Up Writing Environment…** asks them again
in a project that exists. Everything goes into the project's own files, so other
folders keep your usual setup, and a co-author or your other computer gets the
same setup with the project. Running it again starts from what the project has:
what you pick replaces it, and a group you turn off goes, except for values you
changed by hand.

1. **Typeface**: Courier Prime (a typewriter face), iA Writer Duo S (monospaced,
   with wider m and w) or Source Serif 4 (a book serif), or your own font.
2. **Size**: 16, 18 or 20 pixels, with a line height of 1.6.
3. **Layout**, each group on unless you turn it off:
   - _Typography_: wrap at the project's width (a serif gets 8 more columns,
     since it is narrower), no line numbers, line highlight or suggestions.
   - _Quiet editor_: no minimap, sticky scroll, lightbulb or highlights; room
     above and below the text.
   - _Quiet window_: no command center, layout buttons or breadcrumbs; a short
     window title.
   - _Zen mode_: centred, without tabs, status bar or activity bar.
   - _Save when you leave the editor_: scribbles save when the editor loses
     focus.
   - _Format on save with Prettier_: wraps scribbles at the project's width when
     you save (see [Wrap width](#wrap-width)).
   - _Typewriter scrolling in Zen mode_, and _Start in Zen mode_ (off by
     default): see [Zen mode](#zen-mode) and
     [Typewriter scrolling](#typewriter-scrolling).
4. **Theme**: [Scribbler Theme](https://theme.scribbler.md)'s Paper, Soft or
   Carbon, or your own theme. When VS Code follows the system's light and dark
   mode (`window.autoDetectColorScheme`), you pick a pair for day and night
   instead. If Scribbler Theme isn't installed, the setup installs it with the
   other extensions you tick (see 7). When you untick it there, Scribbler offers
   to install it once the setup is done, in a notification at the bottom right
   of the window; until then VS Code keeps your own theme.
5. **Spelling language**, for Code Spell Checker, in `cspell.json`: English,
   British English, Dutch, Dutch and British English, German, French or another
   language code. The first choice follows `lang` in the project's metadata.
   Scribbler sets only `language`, so your word list stays. A project with
   another cspell config file keeps it as it is.
6. **Recommended extensions**, in `.vscode/extensions.json`: Scribbler,
   Scribbler Theme, Prettier, markdownlint, Markdown All in One, Code Spell
   Checker and the dictionary for the spelling language. VS Code offers to
   install them to anyone who opens the project, such as a co-author, or you on
   another computer.
7. **Install**: when some of the extensions you ticked aren't installed on this
   computer, the setup offers to install them straight away. **Install now** is
   the default. **Not now** installs nothing: VS Code offers them the next time
   the project opens, at the bottom right of the window. If one fails to
   install, for instance without a network connection, the others still install
   and Scribbler says which one failed. VS Code may first ask whether you trust
   an extension's publisher, once for each publisher you haven't installed from
   before; the installs wait until you answer. **Extensions: Manage Trusted
   Extensions Publishers** lists the ones you trust.

With markdownlint, the project also gets a `.markdownlint.jsonc` tuned for
prose, unless it has a markdownlint config already: no line length rule
(Prettier wraps), punctuation allowed at the end of a heading, and a bold or
italic paragraph not taken for a missing heading. Add the names you want spelled
the same way everywhere to its `MD044` list.

Editor settings go in a `[markdown]` block, so `scribbler.yaml` and other files
keep your usual font. The theme, the quiet window and Zen mode are window
settings, which VS Code applies only with the project folder open on its own: in
a workspace of several folders Scribbler leaves them out and says so.

**Scribbler: Remove Writing Setup** takes out what the setup wrote: each setting
that still has a value the setup writes (one you changed stays), the
recommendations it added, and `.markdownlint.jsonc` while it is unchanged.
`cspell.json` stays, since it holds your own words, and the extensions stay
installed.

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
  its folder or any folder above it), Create Project and Import Markdown Folder…
  write a `.prettierrc` that sets only `proseWrap: always`. The width still
  comes from `.editorconfig`.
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

![A scene in Zen mode: the page centred in Courier Prime, with nothing beside it](images/zen.webp)

While in Zen, Scribbler also hides the editor's scrollbar, the overview ruler
with its marks for warnings, changes and search matches, the row of editor
buttons, and the lines on either side of the centred page (the editor group
border, in `workbench.colorCustomizations`), in the project's settings: in Zen's
centred layout they would stand beside the page instead of at the edge of the
window. The buttons and the lines are window settings, so they are hidden only
with the project folder open on its own, not in a workspace of several folders.
Leaving Zen through Scribbler puts back what was there before, such as the
scrollbar width the writing setup chose or a border colour of your own; a
setting you changed while in Zen keeps your value. Zen entered or left in
another way (the View menu, **View: Toggle Zen Mode**) is not something
Scribbler can see: then they stay as they were until you next toggle Zen through
Scribbler.

To start in Zen when the project opens, set `scribbler.zen.onOpen` to `true` in
the project's settings. VS Code also reopens a window in Zen when you closed it
in Zen (`zenMode.restore`, on by default).

## Typewriter scrolling

**Scribbler: Toggle Typewriter Scrolling** (Cmd+K T, or Ctrl+K T on Windows and
Linux) keeps the line you type on in the middle of the editor, as on a
typewriter. A click with the mouse doesn't move the page; the arrow keys and
typing do.

It works from the first line: while it's on, the top half of the editor stays
blank above a scribble's first line, so even an empty scribble starts in the
middle. That blank space is a fixed 400 pixels, because VS Code doesn't tell
Scribbler how tall the editor is. On a tall screen the first few lines sit a
little above the middle; on a low one they start a little below it, and the
first keystroke moves them up.

It is `editor.cursorSurroundingLines` at 999 and `editor.padding.top` at 400 for
markdown, in the project's own `.vscode/settings.json`, so it applies to
scribbles in this project only and the editor's own smooth scrolling does the
work. Being project settings, they are in your save points too. Turning it off
gives the top padding back to the writing setup's 32 pixels, or takes it away
when the project has no writing setup. A top padding of your own doesn't survive
typewriter scrolling: set it again afterwards.

`scribbler.typewriter.default` says how typewriter scrolling starts when the
project opens:

- `off` (the default): off;
- `on`: on;
- `withZen`: on in Zen mode and off outside it. Toggling Zen through Scribbler
  switches typewriter scrolling with it.

When the project opens, Scribbler sets typewriter scrolling to its default, so
the state a save point holds never surprises you or a co-author.

## Fonts

VS Code's editor uses only fonts installed on your computer, so a project's
typeface shows only once it is installed. When you pick one that isn't,
Scribbler offers to download it from the font's own repository on GitHub and
install it for your user account: in `~/Library/Fonts` on macOS,
`%LOCALAPPDATA%\Microsoft\Windows\Fonts` on Windows and `~/.local/share/fonts`
on Linux. No administrator is needed. Each file is checked against a checksum
built into Scribbler before anything is installed. The three fonts are free
under the [SIL Open Font License](https://openfontlicense.org). Reload the
window afterwards to use the font.

Scribbler contacts the network only when you click **Download and Install**.

When a project you open writes in one of these fonts and your computer lacks it,
for instance a co-author's project or your own on another computer, Scribbler
offers the download once per session. **Don't Ask Again** stops the offer for
that font.

**Scribbler: Change Font…** changes only the typeface of the project's
scribbles: one of the three, or any font you have installed. It moves the wrap
column with it when the project wraps at a column.

## Spelling and grammar

The setup uses Code Spell Checker, which is light and works in many languages.
It knows words from a list, so it can flag a correct Dutch compound it has never
seen. Two alternatives, if you want more:

- [LTeX+](https://ltex-plus.github.io/ltex-plus) runs LanguageTool on your own
  computer and checks grammar as well as spelling, in Dutch and English among
  others. It starts a Java server in the background, so it is heavier.
- [Harper](https://writewithharper.com) checks English grammar, fast and
  offline. English only.

Scribbler doesn't set them up for you.
