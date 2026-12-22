# Save points

Scribbler can keep the history of your project: every version you save stays
available, so you can see what changed and go back to an earlier version of one
scene or of the whole project. Scribbler uses git for this, but you don't need
to know git.

## Turn on save points

Open the **Save Points** view in the Scribbler sidebar and click **Turn On Save
Points**. Scribbler makes a first save point called 'Start' with the project as
it is now. Exports stay out of the history, unless the folder already has a
`.gitignore`: add a line `exports/` to it yourself then.

Save points need [git](installation.md#optional-git-for-save-points) on your
computer. If git doesn't know your name and email yet, Scribbler asks for them,
because every save point carries both. Choose **Use for all projects on this
computer** to enter them only once. Your email stays on this computer unless you
send save points to a server.

### A project inside a larger repository

If the project folder is already inside a git repository, for example next to
the code of a website, Scribbler asks whether to use that one:

- **Use That Repository** keeps the project's history there. Scribbler changes
  and saves only files in the project folder. Exports do go into the save
  points, unless you add a line `exports/` to a `.gitignore` in the project
  folder.
- **Don't Ask Again** leaves the project without a history, and Scribbler
  doesn't ask again in this workspace. **Turn On Save Points** then asks once
  more: that repository, or a separate history in the project folder.
- **Cancel** leaves the project without a history for now: Scribbler asks again
  the next time you open the workspace. **Turn On Save Points** starts a
  separate one in the project folder.

Moving or renaming the project folder inside such a repository hides its earlier
save points. Move the folder back to see them again.

A folder inside the project that is a git repository itself keeps its own
history: save points don't hold its files.

## Make a save point

A save point is a version of the whole project with a name you choose, such as
"Finished chapter 3". Make one whenever you reach a point you might want to come
back to:

- click the `Save point: …` item in the status bar,
- click **+** in the Save Points view's title bar, or
- run **Scribbler: Create Save Point…**.

Type a name and, if you like, a description. Scribbler saves your open editors
first.

## Autosave

Once a project has its first save point, Scribbler keeps your saved changes in
the history every 10 minutes. Text you haven't saved in the editor isn't in it.

Autosaves are temporary: the next save point takes the place of the autosaves
since the last one. Text you wrote and deleted between two save points is
therefore gone from the history once you make the second.

The status bar shows how long ago the project was last kept. Hover over it to
see whether there are changes since, and why autosave is paused if it is.

Change the timer in `scribbler.yaml`:

```yaml
git:
  autosave: true # false turns the timer off
  intervalMinutes: 10 # from 1 minute to 1440 (a day)
```

## See what changed

The Save Points view lists the history, newest first. Each save point shows how
long ago you made it and how many words the project gained or lost since the one
before. Hover over one for its date, description and changed files.

![The Save Points view with named save points, how long ago each was and its word change, beside an earlier version of a scene in a diff with Restore This Version in the editor title](images/save-points.webp)

- **Click a save point** to see what it changed, with the old text on the left
  and the new text on the right.
- **Changes since '…'**, at the top, compares the last save point with your
  files now. Expand it to see the autosaves.
- **Right-click a save point** and choose **Compare with Current** to compare it
  with your files now.
- **Before deleting '…'** is a copy of the project right before you deleted
  something permanently. See
  [Recover deleted scribbles](outliner.md#recover-deleted-scribbles).
- **Changed outside Scribbler** marks changes made with git itself or another
  program.

## Go back to an earlier version

Going back is a new step in the history, so you can always return to where you
were.

### One scribble

1. Right-click the scribble in the outline or in its editor and choose **Show
   Earlier Versions…**.
2. Pick a version. It opens next to your current text.
3. Click **Restore This Version** in the editor's title bar.

The earlier text is now in the editor, unsaved. Save to keep it, or undo to take
it back.

### The whole project

Right-click a save point and choose **Restore Project to This Save Point**.
Every scribble and the outline go back to how they were: files you added since
are removed, and deleted files come back. Your current text is kept in the
history first. Autosaves can be restored the same way.

Files that git ignores, such as your exports, stay as they are.

### Go back to the previous save point

**Scribbler: Go Back to Previous Save Point** takes the project back to the save
point before the last one, so it takes out everything you wrote since then. The
question first says how many words that is. Go back once more to return to where
you were.

## Working on two computers

To write on a desktop and a laptop, connect the project to a private repository
on a server both can reach, such as GitHub.

### Connect the project to GitHub

1. Run **Scribbler: Connect to GitHub…**.
2. Sign in to GitHub in your browser, if VS Code asks.
3. Choose a name for the repository.

Scribbler creates a private repository on your account and sends your save
points to it. This needs git 2.31 or newer.

### Connect the project to another server

For GitLab, Codeberg or a server of your own:

1. Create a new, empty repository on the website: no README, license or
   `.gitignore`.
2. Copy its address, such as `https://gitlab.com/you/novel.git`.
3. Run **Scribbler: Connect to a Server…** and paste the address.

Scribbler never asks for a password. If the server wants one, set git up once to
sign in by itself, with a credential helper or an SSH key.

### Open the project on the second computer

1. Run **Scribbler: Open Project from Server…**.
2. Choose **From GitHub** and pick the repository, or **From an Address** and
   paste the address.
3. Pick the folder to put the copy in.

### Keeping the two in step

Make a save point before you leave one computer, and open the project on the
other. Once connected, Scribbler sends every save point to the server and gets
the latest changes when the project opens. Autosaves stay on your computer.

To do either by hand, run **Scribbler: Send Save Points** or **Scribbler: Get
Latest Changes**. To turn off doing it by itself, change `scribbler.yaml`:

```yaml
git:
  pushOnSavePoint: false # send every save point to the server
  pullOnOpen: false # get the latest changes when the project opens
```

When something is in the way, Scribbler changes no files and says what to do. It
can't combine two histories: if you made save points on both computers without
sending them, you need `git pull`, or an app such as GitHub Desktop.

**Sharing.** Anyone who can open the repository can read the whole history,
including text you deleted later. If the project is inside a larger repository,
sending a save point sends that repository's whole history. Scribbler asks
first.

## Turning it off

Set `scribbler.git.enabled` to `false` in your settings, and Scribbler runs no
git command at all. In a workspace you haven't trusted, save points are always
off.

[Technical details](technical-details.md#save-points-and-git) lists what
Scribbler does in git for each of these.
