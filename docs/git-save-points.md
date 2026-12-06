# Save points

Scribbles can keep the history of your project: every version you save stays
available, so you can see what changed and go back to an earlier version of one
scene or of the whole project. You don't need to know git to use it; Scribbles
uses git underneath and never asks you for git commands.

## Turn on history

Open the **Save Points** view in the Scribbles sidebar, below the Inspector
(click its title to expand it). A project without a history shows **Start
Tracking History**. Click it, and Scribbles:

- starts a history (a git repository) in the project folder,
- writes a `.gitignore` that leaves out `build/` (where exports go) and
  `.DS_Store`, unless the folder has a `.gitignore` already,
- makes a first save point called "Start" with the project as it is now.

The command is also in the Command Palette: **Scribbles: Start Tracking
History**.

Save points need git on your computer. If Scribbles can't find it, the view says
so, with a link to download it. Scribbles also needs a name and email to put on
your save points; if git doesn't have one yet, Scribbles tells you how to set
them.

### A project inside a larger repository

If the project folder is already inside a git repository, for example next to
the code of a website, Scribbles uses that repository. It never starts a second
one inside it. Everything Scribbles does is limited to the project folder: save
points hold only the project's files, and going back to a save point only
changes files in the project folder. Your other files, and changes you have
staged for them, stay exactly as they are.

## Autosave

Once a project has its first save point, Scribbles keeps your saved changes in
the history every 10 minutes: an autosave. It only does so when a file in the
project changed, and only what you saved: text you typed but did not save yet
stays in the editor until you save it. Autosaves are not meant to be looked at
one by one; the next save point you make replaces them (see below).

The status bar shows when the project was last saved in its history, for example
`Saved 4 min ago`. Hover over it to see your last save point, whether there are
changes that are not in the history yet, and whether autosave runs. When
autosave can't run, for example because git doesn't know your name and email
yet, it pauses and the tooltip says why.

In a project inside a repository that Scribbles did not start, autosave waits
until you make your first save point there, so Scribbles never adds history to a
repository you didn't ask it to.

Change the timer in `scribbles.yaml`:

```yaml
git:
  autosave: true # false turns the timer off
  intervalMinutes: 10
```

## Turning it off

Set `scribbles.git.enabled` to `false` in your settings to turn off every
history feature: Scribbles then runs no git command at all.

In a workspace you have not trusted, save points are always off. Running git in
a folder can run programs that the folder's own git settings name, so Scribbles
waits until you trust the workspace. The Save Points view has a button that
opens the trust dialog.
