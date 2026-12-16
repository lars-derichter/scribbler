# Save points

Scribbler can keep the history of your project: every version you save stays
available, so you can see what changed and go back to an earlier version of one
scene or of the whole project. You don't need to know git to use it; Scribbler
uses git underneath and never asks you for git commands.

## Turn on save points

Open the **Save Points** view in the Scribbler sidebar, below the Inspector
(click its title to expand it). A project without a history shows **Turn On Save
Points**. Click it, and Scribbler:

- starts a history (a git repository) in the project folder,
- writes a `.gitignore` that leaves out `exports/` (where exports go) and
  `.DS_Store`, unless the folder has a `.gitignore` already,
- makes a first save point called 'Start' with the project as it is now.

The command is also in the Command Palette (**Scribbler: Turn On Save Points**),
and the status bar shows `No save points` for a project without a history: click
it to do the same.

Save points need git on your computer. If Scribbler can't find it, the view says
so, with a link to download it.

Every save point carries your name and email. A git that was just installed
doesn't know them yet, so the first time you turn on save points or make a save
point, Scribbler asks: click **Enter Name and Email…**, type your name and your
email, and choose where git keeps them:

- **Use for all projects on this computer** (recommended) writes them to your
  own git settings, the ones every git repository on this computer uses. You
  never have to enter them again.
- **Only this project** writes them to this project's history settings, so each
  new project asks again.
- For a project that keeps its history in a
  [larger repository](#a-project-inside-a-larger-repository), that choice reads
  **Only the repository in '<folder>'**: the settings are that repository's, so
  they go on every commit made there, not only on this project's save points.

Scribbler never changes your git settings without that choice. Your email stays
on this computer unless you send save points to a server (see
[Working on two computers](#working-on-two-computers)). **How to Set Them**
explains how to set them with git yourself instead.

### A project inside a larger repository

If the project folder is already inside a git repository, for example next to
the code of a website, Scribbler asks once whether to keep the project's history
in that repository. Running git there also runs that repository's own settings
and hooks, so Scribbler never uses a repository that starts above your project
folder without asking. When you agree, Scribbler remembers it for this
workspace.

- **Use That Repository**: Scribbler uses that repository and never starts a
  second one inside it. Everything Scribbler does is limited to the project
  folder: save points hold only the project's files, and going back to a save
  point only changes files in the project folder. Your other files, and changes
  you have staged for them, stay exactly as they are.
- **Cancel**: the project has no history yet. **Turn On Save Points** then
  starts one in the project folder itself, separate from the repository around
  it. Choose it, for example, when the repository around the project keeps the
  settings in your home folder.

In a repository Scribbler did not start, it writes no `.gitignore`: your exports
in `exports/` go into the save points too, unless that repository already
ignores them. Add a line `exports/` to a `.gitignore` in the project folder to
leave them out.

**Moving or renaming the project folder** inside such a repository hides its
earlier save points: Scribbler finds them by the folder they were made in, and
can't follow a moved project. The Save Points view then says so: "Earlier save
points were made when this project was in 'book'; Scribbler can't follow a moved
project". They are still in the repository: move the folder back to see them, or
reach them with git. Scribbler never saves the old folder's removal, because
that folder is outside the project now.

### A folder with a history of its own

A folder inside the project that is a git repository itself (say a `research`
folder you keep with git separately) has its own history, which Scribbler
doesn't keep: save points don't hold its files, and its changes don't count as
changes of the project. The status bar's tooltip names such folders.

## Make a save point

A save point is a version of the whole project with a name you choose, such as
"Finished chapter 3". Make one whenever you reach a point you might want to come
back to:

- click the `Save point: …` item in the status bar,
- click **+** in the Save Points view's title bar, or
- run **Scribbler: Create Save Point…** from the Command Palette.

Type a name, then, if you like, a sentence or two about what changed (press
Enter to leave the description out). Scribbler saves your open editors first, so
the save point holds exactly what you see.

A save point also holds the records Scribbler keeps of Word exports, in
`.scribbler/exports` (see
[Revising and commenting](review.md#reading-a-reviewed-word-file-back)), so a
document you sent out for review can still be read back on another computer.
Restoring the project or going back leaves that folder as it is: the records are
not part of the manuscript, and a document you sent to an editor stays sent
whatever you restore.

If a `.gitignore` file tells git to ignore one of the project's scribbles or
`scribbler.yaml`, a save point would quietly leave it out. Scribbler makes no
save point (and no autosave) then, and names the file, so you can change the
`.gitignore` first.

## Autosave

Once a project has its first save point, Scribbler keeps your saved changes in
the history every 10 minutes: an autosave. It only does so when a file in the
project changed, and only what you saved: text you typed but did not save yet
stays in the editor until you save it. Autosaves are not meant to be looked at
one by one: the next save point you make takes the place of the autosaves since
the last one, so your history shows one named step instead of a row of
autosaves. The save point holds the project as it is when you make it: text you
wrote in an autosave and deleted afterwards is not in it. That is why a
[permanent delete](outliner.md#recover-deleted-scribbles) first keeps the
project in an entry of its own, `Before deleting '<title>'`. That entry takes
the place of the autosaves before it in the same way, and no save point replaces
it.

Autosaves that already went to another computer (see
[Working on two computers](#working-on-two-computers)) are never replaced. They
stay in the history as they are.

The status bar shows when the project was last saved in its history:
`Save point: 4 min ago` after a save point, `Autosave: 4 min ago` after an
autosave. Hover over it to see your last save point, whether there are changes
that are not in the history yet, and whether autosave runs. When autosave can't
run, for example because git doesn't know your name and email yet, it pauses and
the tooltip says why. Make a save point to enter them.

In a project inside a repository that Scribbler did not start, autosave waits
until you make your first save point there, so Scribbler never adds history to a
repository you didn't ask it to.

Change the timer in `scribbler.yaml`:

```yaml
git:
  autosave: true # false turns the timer off
  intervalMinutes: 10 # from 1 minute to 1440 (a day)
```

With `autosave: false`, Scribbler still keeps the project in the history before
a [permanent delete](outliner.md#recover-deleted-scribbles): that copy is not an
autosave.

## See what changed

The Save Points view lists the project's history, newest first. Each save point
shows how long ago you made it and how many words the project gained or lost
since the save point before it, for example `2 hours ago · +345 words`. Hover
over one to see its full date, its description and the files it changed.

![The Save Points view with named save points, how long ago each was and its word change, beside an earlier version of a scene in a diff with Restore This Version in the editor title](images/save-points.webp)

- **Changes since '<last save point>'** sits on top when there are autosaves or
  changes that no save point holds yet. It shows how many words the project
  gained since the last save point. Expand it to see the autosaves.
- A save point with autosaves before it can be expanded to show them, when they
  went to another computer before the save point was made and so stayed in the
  history.
- `Before deleting '<title>'`, with a trash can icon, is the project right
  before a permanent delete: the deleted scribbles' text is in it. It is not a
  save point: Go Back, the status bar and autosave pass it by, and no save point
  replaces it. Compare it with now or restore it like a save point.
- Changes made with git itself, or by another program, show muted as
  `changed outside Scribbler`.
- **Show Older Save Points** is the last item when the history goes back further
  than the view reads at once (the newest 1000 commits of the repository, which
  in a repository shared with code can hold few of the project's own). Click it
  to show the next 1000. The status bar, autosave and Go Back always find your
  last save points, however far back they are, and the palette's Restore and
  Compare commands offer your 20 newest save points even when the view shows
  fewer.

Click a save point to see what it changed: one editor opens with a diff for each
changed file, the save point before it on the left and this one on the right.
Clicking **Changes since…** compares the last save point with your files now. To
compare any save point with your files now, right-click it and choose **Compare
with Current**, or run **Scribbler: Compare Save Point with Current…** and pick
the save point. The earlier versions are read-only.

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
read it over, then save to keep it (the notification has a **Save** button), or
press Cmd+Z (Ctrl+Z on Windows and Linux) to take it back. Restoring one
scribble makes no save point by itself.

Scribbler finds a scribble in every save point even when its file was renamed
since, because the outline gives each scribble a fixed id.

### The whole project

Right-click a save point in the Save Points view and choose **Restore Project to
This Save Point**, or run **Scribbler: Restore Project to Save Point…** from the
Command Palette and pick the save point. After you confirm, every scribble and
the outline go back to how they were at that save point: files added since are
removed, deleted files come back. Scribbler first saves your open editors and
keeps your current text in the history as an autosave, and the restore itself
becomes a new save point called `Restored '<name>'`. Changing your mind is one
more restore away.

Files that git ignores, such as your exports in `exports/`, are in no save
point, so a restore leaves them alone. The records of Word exports in
`.scribbler/exports` stay as they are too. If the save point you go back to has
a file where you now have an ignored file, Scribbler stops before changing
anything and names the file: move or rename it, then restore again.

When a restore fails half way (a full disk, another git program holding the
history), Scribbler puts the history back where it was and keeps your files as
they are. If it cannot put everything back, the message says where the history
now points and names the entry in the Save Points view that holds your text from
before the restore, usually an autosave: restore that entry to get your text
back.

Autosaves can be restored the same way: expand a save point, or **Changes
since…**, to see them.

### Go back to the previous save point

**Scribbler: Go Back to Previous Save Point**, in the Command Palette or the
Save Points view's **…** menu, takes the project back to the save point before
the last one, after asking. That takes out everything you wrote since that
earlier save point, the last save point included, and the question says so, with
how many words that is. This is not VS Code's Undo Last Commit, which keeps your
changes: here the files go back. Like a restore, it keeps everything in the
history and is itself a save point (`Back to '<name>'`), so you can restore what
it took out, or go back once more to return to where you were. It needs at least
two save points.

## Working on two computers

To write on a desktop and a laptop, keep the project in a repository on a server
both can reach: a private repository on GitHub, GitLab, Codeberg or a server of
your own.

### Connect the project to GitHub

Run **Scribbler: Connect to GitHub…** from the Command Palette or the Save
Points view's **…** menu.

1. VS Code asks you to sign in to GitHub in your browser, the first time. It is
   the same GitHub account VS Code uses for everything else, and VS Code keeps
   it: Scribbler stores no password or token of its own.
2. Scribbler suggests a name for the repository, made from the project's title.
   Change it if you like.
3. Scribbler creates a private repository with that name on your GitHub account,
   sends your save points to it, and turns on sending and getting in
   `scribbler.yaml`. **Open on GitHub** shows it in your browser.

The repository is always private. To share it, change that in its settings on
github.com.

After that, Scribbler signs in with the same account every time it sends save
points or gets the latest changes for this project. If GitHub refuses (you
signed out of GitHub in VS Code, say), the message has a **Sign In to GitHub**
button. Signing in through VS Code needs git 2.31 or newer.

### Connect the project to another server

For GitLab, Codeberg or a server of your own:

1. On the website, create a new, empty repository: no README, no license, no
   `.gitignore`. Copy its address, such as `https://gitlab.com/you/novel.git` or
   `git@gitlab.com:you/novel.git`.
2. Run **Scribbler: Connect to a Server…** from the Command Palette or the Save
   Points view's **…** menu, and paste the address.

Scribbler checks that the repository is empty, sends your save points to it, and
turns on sending and getting in `scribbler.yaml`. A repository that has save
points of its own already (a README counts) is refused: Scribbler never mixes
two histories.

### Open the project on the second computer

On the second computer, run **Scribbler: Open Project from Server…** from the
Command Palette. It works without a folder open, and the Scribbler view has a
button for it while no folder is open.

- **From GitHub**: VS Code asks you to sign in, the first time; pick the
  project's repository from your list. Scribbler keeps signing in with that
  account for this copy, as on the first computer.
- **From an Address**: paste the address the server shows under **Clone** or
  **Code**.

Pick the folder to put the copy in. Scribbler makes a new folder in it, named
after the repository, and never copies over a folder that exists. Then it opens
the copy, in this window or a new one.

### Keeping the two in step

Connecting turns these two settings on in `scribbler.yaml`:

```yaml
git:
  pushOnSavePoint: true # send every save point to the server
  pullOnOpen: true # get the latest changes when the project opens
```

- With `pushOnSavePoint`, every save point you make (and every restore or going
  back, which are save points too) goes to the server right after. Scribbler
  sends that save point and the history below it, nothing newer. Autosaves stay
  on your computer until the next save point takes them along.
- With `pullOnOpen`, opening the project gets what the other computer sent and
  brings your files up to date, as long as this computer has nothing the server
  doesn't have. If you have unsaved editors when the project opens, it waits. If
  you start typing while it downloads, it changes no files and says so, with
  buttons to save and to get the latest changes again.
- **Scribbler: Send Save Points** and **Scribbler: Get Latest Changes**, in the
  Command Palette or the Save Points view's **…** menu, do the same whenever you
  like, with or without these settings. Send Save Points sends your newest save
  point; autosaves made after it stay on this computer until the next save
  point.

Both run in the background, with a spinner in the status bar, and give up when
the server takes too long to answer. Messages name the server by its host, such
as `github.com`, or call it "the server" when it is a folder on this computer.

The habit that keeps this simple: make a save point before you leave one
computer, and let the other one get the latest changes when you start. When that
goes wrong, Scribbler stops and changes nothing:

- **The server has newer changes**: your save point was not sent, because the
  other computer sent something first. It is safe on this computer.
- **Both computers have save points the other doesn't have**: Scribbler doesn't
  combine two histories. Combining them takes git itself (`git pull`, which may
  ask you to settle conflicting lines), or a git app such as GitHub Desktop.
- **An ignored file in the way**: the latest changes have a file where this
  computer has a file that git ignores. Scribbler names it; move or rename it,
  then get the latest changes again.
- **Changes in the way**: files on this computer have changes that are not in
  the history yet, and the latest changes would overwrite them.
- **An editor changed while downloading**: you typed in one of the project's
  files while Scribbler was getting the latest changes. Scribbler keeps what it
  downloaded but changes no files. Save the editor (or undo your typing), then
  get the latest changes again.

**Signing in.** A project you connected with **Connect to GitHub…** signs in
with your GitHub account in VS Code. For any other server, Scribbler never asks
for a password: git runs without a terminal, so a server that wants one refuses,
and Scribbler says so. Set git up once to sign in on its own, with a credential
helper (Git Credential Manager, or the macOS keychain helper that comes with
git) or an SSH key, and Scribbler uses that.

If the project is a folder inside a larger repository, sending a save point
sends that repository's whole history, including changes outside the project
that you made with git. Scribbler asks before the first time in each workspace,
and again when the address or the branch it sends to changes. The question names
both: the address is where git pushes (`git remote get-url --push origin`),
which can differ from where it gets changes. Getting the latest changes only
goes ahead when they change nothing outside the project folder.

## What Scribbler never does

- It never forces a send, and never rewrites history that went to a server:
  autosaves that were sent stay as they are.
- It never changes, stages or saves files outside the project folder, in the
  history or on disk.
- It never takes text out of the history: a save point replaces only autosaves
  whose text it holds, a permanent delete first keeps the project in an entry no
  save point replaces, and going back is a new step.
- It never combines two histories or settles conflicts for you.
- It never writes to the `.git` folder itself; it only runs git commands.

## For git users

Each save point is a commit on the current branch with a
`Scribbler-Save-Point: <project path>` trailer; each autosave has a
`Scribbler-Autosave: <project path>` trailer; the copy before a permanent delete
has a `Scribbler-Before-Delete: <project path>` trailer. Commits are built with
plumbing in a temporary index (`read-tree`, `add -A -- <project>`, `write-tree`,
`commit-tree`) and the branch moves with `update-ref` and the expected old
value, so a branch that moved meanwhile refuses the write. It is the branch HEAD
pointed to when the write started: a switch to another branch meanwhile refuses
the write too. Your own index is only reset for the project's paths.

A save point (and a `Before deleting` commit) replaces only the autosaves right
below it that are unpushed, are no merges, carry exactly the message Scribbler
writes (`Autosave` and the trailer) and change nothing outside the project
folder. A commit you amended or wrote yourself with the trailer is never
replaced.

| In Scribbler                      | In git                                                                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Turn On Save Points               | `git init`, a `.gitignore`, the first commit                                                                                                                                                                                          |
| Autosave                          | a commit of the project folder only, when it changed                                                                                                                                                                                  |
| Create Save Point…                | a commit; the run of unpushed autosaves right below it, if any, is replaced by it (one `update-ref`, no rebase)                                                                                                                       |
| Restore Project / Go Back         | an autosave of the current state, then a commit whose project tree is the old one; files updated with `read-tree -m -u`                                                                                                               |
| Delete Permanently, Empty Trash   | a commit `Before deleting …` of the project folder, even when nothing changed; it replaces the unpushed autosaves right below it, and a save point never replaces it                                                                  |
| Show Earlier Versions…            | `git show <commit>:<file>`, found through the scribble's id in each commit's `scribbler.yaml`                                                                                                                                         |
| Click a save point                | `git diff <previous> <commit> -- <project>`                                                                                                                                                                                           |
| Open Project from Server…         | `git clone --template= --no-checkout <address> <folder>`, then `git checkout -f HEAD -- .`; from GitHub it also sets `scribbler.signIn=github` in the copy                                                                            |
| Connect to GitHub…                | creates a private repository through the GitHub API, sets `scribbler.signIn=github` in the repository's own config, then adds the remote and pushes as Connect to a Server… does (no `ls-remote`: the repository is new)              |
| Connect to a Server…              | `git ls-remote <address>` must list nothing; then `git remote add origin <address>` (or an `origin` with that address) and `git push --set-upstream origin <branch>`, never forced; a remote it added goes again when that push fails |
| Send Save Points, pushOnSavePoint | `git push <remote> <save point>:<remote branch>`, to the push URL that was shown (`git remote get-url --push`), never forced; by hand, the newest save point on the branch                                                            |
| Get Latest Changes, pullOnOpen    | `git fetch <remote>`, then `git merge --ff-only` when this branch is behind, the incoming changes stay inside the project, and HEAD did not move during the fetch                                                                     |

**The GitHub sign-in.** In a repository with `scribbler.signIn=github` (only
Connect to GitHub… sets it), Scribbler's own `push` and `fetch` to an
`https://github.com/` address carry the token of VS Code's GitHub session, with
the `repo` scope, as an `Authorization` header in `GIT_CONFIG_COUNT` variables
scoped to `https://github.com/`: never on the command line, in a remote URL or
in a config file. Those commands run with `core.hooksPath` pointed at an empty
folder, so no hook runs with the token in its environment: your `pre-push` and
`reference-transaction` hooks don't run for Scribbler's sends and gets. To stop
it, `git config --unset scribbler.signIn`, and git signs in on its own again.

Commits you make yourself show in the Save Points view as "changed outside
Scribbler". Scribbler refuses to write while a merge, rebase or cherry-pick is
in progress, on a detached HEAD, or without `user.name` and `user.email`.

## Turning it off

Set `scribbler.git.enabled` to `false` in your settings to turn off every
history feature: Scribbler then runs no git command at all.

In a workspace you have not trusted, save points are always off. Running git in
a folder can run programs that the folder's own git settings name, so Scribbler
waits until you trust the workspace. The Save Points view has a button that
opens the trust dialog.
