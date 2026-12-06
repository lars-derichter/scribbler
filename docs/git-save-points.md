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

## Make a save point

A save point is a version of the whole project with a name you choose, such as
"Finished chapter 3". Make one whenever you reach a point you might want to come
back to:

- click the `Saved …` item in the status bar,
- click **+** in the Save Points view's title bar, or
- run **Scribbles: Create Save Point…** from the Command Palette.

Type a name, then, if you like, a sentence or two about what changed (press
Enter to leave the description out). Scribbles saves your open editors first, so
the save point holds exactly what you see.

## Autosave

Once a project has its first save point, Scribbles keeps your saved changes in
the history every 10 minutes: an autosave. It only does so when a file in the
project changed, and only what you saved: text you typed but did not save yet
stays in the editor until you save it. Autosaves are not meant to be looked at
one by one: the next save point you make takes their place. Nothing is lost,
because the save point holds everything they held; your history just shows one
named step instead of a row of autosaves.

Autosaves that already went to another computer (see
[Working on two computers](#working-on-two-computers)) are never replaced. They
stay in the history as they are.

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

## See what changed

The Save Points view lists the project's history, newest first. Each save point
shows how long ago you made it and how many words the project gained or lost
since the save point before it, for example `2 hours ago · +345 words`. Hover
over one to see its full date, its description and the files it changed.

- **Changes since "<last save point>"** sits on top when there are autosaves or
  changes that no save point holds yet. It shows how many words the project
  gained since the last save point. Expand it to see the autosaves.
- A save point with autosaves before it can be expanded to show them, when they
  went to another computer before the save point was made and so stayed in the
  history.
- Changes made with git itself, or by another program, show muted as
  `changed outside Scribbles`.

Click a save point to see what it changed: one editor opens with a diff for each
changed file, the save point before it on the left and this one on the right.
Clicking **Changes since…** compares the last save point with your files now. To
compare any save point with your files now, right-click it and choose **Compare
with Current**. The earlier versions are read-only.

The refresh button in the view's title bar reads the history again, for example
after you changed it with another program while VS Code was in the background.

## Go back to an earlier version

Nothing you do here deletes anything from the history. Going back is itself a
new step in the history, so you can always come back to where you were.

### One scribble

Right-click a scribble in the outline, or in its editor, and choose **Show
Earlier Versions…**. The list shows the save points where the scribble's text
was different from now, with how long ago they were and how many words more or
fewer that version has. Pick one: a diff opens with that version on the left and
your current text on the right.

To take the earlier version, click **Restore This Version** in the diff editor's
title bar. The earlier text replaces the current text in the editor, unsaved:
read it over, then save to keep it, or press Ctrl+Z (Cmd+Z on a Mac) to take it
back. Restoring one scribble makes no save point by itself.

Scribbles finds a scribble in every save point even when its file was renamed
since, because the outline gives each scribble a fixed id.

### The whole project

Right-click a save point in the Save Points view and choose **Restore Project to
This Save Point…**. After you confirm, every scribble and the outline go back to
how they were at that save point: files added since are removed, deleted files
come back. Scribbles first saves your open editors and keeps your current text
in the history as an autosave, and the restore itself becomes a new save point
called `Restored "<name>"`. Changing your mind is one more restore away.

Autosaves can be restored the same way: expand a save point, or **Changes
since…**, to see them.

### Undo the last save point

**Scribbles: Undo Last Save Point**, in the Command Palette or the Save Points
view's **…** menu, takes the project back to the save point before the last one,
after asking. Like a restore, it keeps everything in the history and is itself a
save point (`Undo "<name>"`); undo it again to get the undone save point back.
It needs at least two save points.

## Turning it off

Set `scribbles.git.enabled` to `false` in your settings to turn off every
history feature: Scribbles then runs no git command at all.

In a workspace you have not trusted, save points are always off. Running git in
a folder can run programs that the folder's own git settings name, so Scribbles
waits until you trust the workspace. The Save Points view has a button that
opens the trust dialog.
