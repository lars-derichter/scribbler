# M10: Polish en release

## Opdracht

De laatste mijlpaal maakt van een werkende extensie een product dat een
schrijver zonder uitleg kan installeren en gebruiken: een UX-ronde over het
geheel, een icoon, een rondleiding voor de eerste keer, een VSIX, een
release-workflow en een volledige documentatieronde.

De manager splitste de mijlpaal in twee stappen. Eerst bekeek een aparte
reviewer het hele product door de ogen van een schrijver die VS Code een beetje
kent, nooit git gebruikte en van Scrivener komt. Die review liep parallel met de
bouw van M9, alleen lezend. Daarna woog de manager elke bevinding af en schreef
hij de brief voor de implementatie-agent, met de review en zijn oordeel erin.

Brief aan de UX-reviewer (Opus), letterlijk:

```text
You are the UX reviewer for the first release of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a Scrivener-style outliner for plain markdown files with metadata, split/merge, an editable composite view (Scrivenings), export to pandoc-ready markdown, git save points and import. Milestones M1 to M9 are done. This is a read-only review of the whole product as a writer meets it. Do not edit repo files, do not commit, do not push, do not install anything, and do NOT run the e2e suite. Unit tests and scratch scripts are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/ux-m10/.

The target user is a writer who knows VS Code a little, has never used git, and has used Scrivener. Read AGENTS.md, docs/agents/ux-conventions.md, docs/plan.md ("UX outline"), README.md and every user doc in docs/ (not docs/proces/), then package.json `contributes` in full (commands, titles, categories, menus, when clauses, keybindings, views, viewsWelcome, configuration, walkthroughs if any). Then read the extension code that produces user-facing text: every `showInformationMessage`/`showWarningMessage`/`showErrorMessage`, prompter and quick pick, `UserError`, tree item labels, descriptions and tooltips, status bar items, diagnostics messages, the Inspector webview, and the welcome views.

Review the whole flow a new writer goes through:
1. Install, open an empty folder, create a project.
2. Write and organise: new scribbles, rename, move, indent, trash.
3. Metadata in the Inspector, word targets.
4. Split and merge.
5. Scrivenings.
6. Export with pandoc.
7. Start tracking history, save points, restore.
8. Import an existing folder of notes.

Also look at the same flows from the palette alone and from the keyboard alone.

Report, most important first, at most 25 findings. Each finding gets:
- a label: CONSISTENCY, WORDING, DISCOVERABILITY, MENU, KEYBOARD, ACCESSIBILITY, DOCS, ONBOARDING, NIT;
- where it is (file:line or package.json path);
- what the writer experiences;
- the concrete change, with the exact new wording where it is about text.

Look for:
- **Inconsistent wording.** The same thing named differently: scribble/document/file, save point/version/commit, project/manifest. Title case vs sentence case in commands. Ellipsis on commands that ask for input. Message levels that don't match ux-conventions. Jargon (git terms, "manifest", "URI", "frontmatter" vs "front matter") in UI strings.
- **Menus.** Context menus that are too long or badly grouped, commands in the palette that only make sense from a menu (should be hidden with `when`), and missing `when` clauses that show commands where they fail.
- **Keyboard.** Keybinding conflicts with VS Code defaults on macOS, Windows and Linux. Commands without a keyboard path.
- **Accessibility.** Tree items and webview controls without accessible labels, information conveyed by colour only (labels), and the high-contrast theme.
- **Onboarding.** What a walkthrough (`contributes.walkthroughs`) should contain: propose 5 to 7 steps with titles, one-line descriptions and the command each step's button runs.
- **Docs.** Docs that disagree with the code (settings names, defaults, command titles), missing steps, and README gaps for a first release. Propose a README outline and a list of 4 to 6 screenshots (what each shows, which fixture or setup) that would best sell the extension.

Skip personal style preferences. Prefer findings that a writer would actually stumble on.
```

Startprompt van de UX-reviewer, letterlijk. M9 was op dat moment in aanbouw in
dezelfde werkboom:

```text
Read your full brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M10-ux.md and follow it exactly.

One adjustment: milestone M9 (import) is being implemented right now by another agent in the same working tree, so files may change while you read. Skip flow 8 (import) except for proposing a walkthrough step for it: the planned command is "Import Markdown…" and, in the welcome view, "Import Markdown Folder…" (see /private/tmp/claude-501/s/702723154598/scratchpad/brief-M9.md). Review everything else as of HEAD ff75b98 (`git show ff75b98:<path>` gives you a stable view of any file). Never run git commands that write, and don't touch the working tree.
```

De reviewer gaf 25 bevindingen. De manager nam er 24 over. De vraag of de
outline "Binder" moet heten, zoals in Scrivener, legde hij bij Lars: het is een
smaakkwestie met een grote impact op de documentatie. Voor v0.1.0 blijft het
"Outline", en de documentatie zegt "de Scribbles-outline" waar verwarring met de
Outline van VS Code mogelijk is.

Startprompt van de implementatie-agent, letterlijk:

```text
Read your full brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M10.md and follow it exactly.

State of the repo: M9 (import) is finished, including its QC fix round. HEAD is f3f8cbf on main, pushed, CI green. The UX review in the brief was made at ff75b98, before M9 landed: check each finding against the current code, and use M9's real command ids (scribbles.importMarkdown, scribbles.importMarkdownHere, scribbles.importMarkdownFolder; the undo command keeps the id scribbles.undoSplitOrMerge with the title "Undo Last Split, Merge or Import").

docs/backlog.md is the manager's file for unscheduled ideas and bugs. Don't edit it. If you run into something worth doing that is outside this brief, don't build it: list it under "Out of scope" in your report and the manager will put it in the backlog. The Outline vs Binder question (finding 25) is already there.

Never run e2e while another run is going: check `pgrep -f "\.vscode-test"` first. Stage files by path, never `git add -A` or `git add .`. Do not push, tag or create releases. Do not install anything, globally or as a dependency, without asking the manager first; if a permission is denied, stop and report it instead of working around it.
```

Brief aan de implementatie-agent (Opus), letterlijk, met de UX-review en het
oordeel van de manager per bevinding:

```text
You are the implementation agent for milestone M10 (polish and release) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Milestones M1 to M9 are done. Read AGENTS.md, docs/plan.md, docs/agents/ux-conventions.md (mandatory), docs/agents/testing.md, docs/agents/release.md, README.md, CHANGELOG.md and every user doc in docs/ (not docs/proces/, which is read-only for you), package.json and .vscodeignore. Then read the UX review below, which another reviewer made of the whole product.

This milestone turns nine milestones of features into a first release a writer can install from a VSIX and understand without help. No new features. The overriding rules: change nothing that loses or misplaces text, keep every existing test green, and every user-facing string follows ux-conventions.

## 1. UX fixes
Work through the UX review findings at the end of this brief, most important first. Implement the ones marked ACCEPT by the manager, as the manager's notes say. Group them into commits by concern (e.g. "Use one name for save points in every message", "Hide outline-only commands from the palette"), not one commit for everything and not one per string. Update e2e expectations that assert changed strings. Update docs that quote changed strings.

## 2. Extension icon
`media/icon.png`, 128×128 (and 256×256 rendered and downscaled if that looks better), derived from `media/scribbles.svg` (the activity bar icon), on a background that works in light and dark marketplace/extension views. Render it with `rsvg-convert` (installed at /opt/local/bin). Keep the source SVG for the icon in `media/icon.svg` so it can be re-rendered, and add an npm script `icon` that renders it. Set `"icon": "media/icon.png"` and a `galleryBanner` in package.json. Commit: `Add extension icon`.

## 3. Walkthrough
`contributes.walkthroughs` with one walkthrough "Get Started with Scribbles" of 5 to 7 steps, as the UX review proposes (adjust to what the code does). Each step:
- a short markdown description (in `media/walkthrough/*.md`);
- a button that runs the command (`command:` links);
- `completionEvents` where a real event exists (e.g. `onCommand:scribbles.createProject`, `onView:scribbles.outline`, `onContext:` keys the extension already sets).

Use media images only if you can render them reliably (an SVG diagram is fine), otherwise markdown only. Test: an e2e asserting the walkthrough is contributed and every command it references exists (`vscode.commands.getCommands`). Commit: `Add getting started walkthrough`.

## 4. Packaging
- Make `npm run package` produce `scribbles-<version>.vsix` cleanly, with no vsce warnings:
  - `repository`, `bugs`, `homepage`, `license`, `icon`, `keywords`, `categories`, and a `description` that sells it in one sentence;
  - README image links that vsce accepts (relative images in a private repo: check how vsce rewrites them; use `--baseImagesUrl` or keep images in the VSIX if needed).
- Check the VSIX contents (`npx vsce ls`): only what the allowlist in .vscodeignore intends, no source maps unless deliberate, no test fixtures, size reported.
- Add a CI job step on ubuntu that runs `npm run package` and uploads the VSIX as a workflow artifact.
- Verify an install in an isolated VS Code without touching the user's own VS Code: `code --user-data-dir <tmp> --extensions-dir <tmp> --install-extension <vsix>`. Then launch with those dirs on a fixture project only if it can be closed reliably. Otherwise verify with `--list-extensions --show-versions` and report what you could not verify.

Commit: `Add VSIX packaging`.

## 5. Release workflow
`.github/workflows/release.yml` runs on `push` of tags `v*.*.*`:
1. Checkout and `npm ci`.
2. Lint, typecheck and unit tests, plus e2e under xvfb, with pandoc installed as in ci.yml.
3. Fail when the tag does not equal `v` + package.json version.
4. `npm run package`.
5. Create a GitHub release for the tag with the VSIX attached, using the preinstalled `gh` CLI and `GITHUB_TOKEN` (`permissions: contents: write`). No third-party release actions. The release notes are the CHANGELOG section for that version, extracted by a small script in `scripts/` with a unit test.

Update docs/agents/release.md to match. Commit: `Add release workflow`.

## 6. Docs pass
- **README:** rewrite it for the first release, following the outline the UX review proposes. A one-paragraph pitch; a feature tour with one short section per feature linking to its doc; install from VSIX (download from the GitHub release, `Extensions: Install from VSIX…`); quick start; requirements (VS Code version from `engines`, git for save points, pandoc optional); settings table; known limitations (be honest: from the docs and the process so far, e.g. Scrivenings refuses ambiguous saves, history doesn't follow a moved project in a larger repo); licence and the codicons attribution.
- **Screenshots:** don't fake them. Create `docs/images/` with a `SHOTLIST.md` listing each screenshot from the UX review. For each, give the file name, what it shows, how to set it up (fixture, theme, window size) and where the README references it. Reference the images in the README with the planned file names inside an HTML comment block, so the README renders cleanly before they exist. The manager will hand the shot list to the user.
- **User docs:** check every doc against the code. Settings names and defaults (generate a list from package.json and compare), command titles, keybindings. Fix every mismatch.
- **CHANGELOG:** turn `[Unreleased]` into a `[0.1.0]` section dated today, grouped (Added; no Changed/Fixed noise for unreleased work), each line written for a writer. Keep an empty `[Unreleased]` above it. Do not bump package.json's version: the manager does that in the release commit.
- **docs/architecture.md and AGENTS.md:** current. AGENTS.md stays concise.

Commits by concern, e.g. `Rewrite README for the first release`, `Add screenshot shot list`, `Fix settings and commands in the docs`, `Prepare changelog for 0.1.0`.

## Tests
Full chain green after each commit (lint, format:check, typecheck, test, build). The e2e suite must be green 5 times in a row at the end (report the tally). Add e2e tests only where behaviour changes (walkthrough commands exist; changed `when` clauses if testable).

## Rules
- Commits on main, one concern each, imperative subjects ≤ 72 chars, no trailing period. End each message with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Do NOT push, do NOT tag, do NOT create releases. Do not touch docs/proces/.
- Do not install dependencies. If you think you need one, stop and report.
- Run nothing in parallel with the e2e suite.

## Done means
Full chain green, coverage ≥ 90% on `src/core/`, e2e green 5 times in a row, `npm run package` clean, `git status` clean.

## Report back
- Commits.
- Verification, with the tally and the VSIX size and contents summary.
- Which UX findings were done, and how.
- Decisions the brief left open, with reasons.
- Anything fragile or not verified in a real UI.
- What the user must do by hand: screenshots, and checking the icon in light, dark and high contrast.

## UX review (with the manager's ACCEPT/REJECT notes)
Manager's notes per finding (the full review text follows below):

1. ACCEPT, with a change: after the two inputs, ask with a quick pick "Use for all projects on this computer" (git config --global; mark it recommended) or "Only this project" (repo-level config; then Start Tracking History must init first and set the identity before the first commit). It is the writer's own git configuration, so the writer chooses; never write global config without that explicit choice. Prefill the name from the OS user name; never prefill an email.
2. ACCEPT, including the Scrivenings fallback (active editor's scribble, else Draft). Use M9's real import command ids.
3. ACCEPT: title "Go Back to Previous Save Point", keep the command id. Use the proposed modal text (with single quotes per #17).
4. ACCEPT (this is a bug): every command run without an argument uses visibleSelection, falling back to the active editor's scribble; context keys from the visible selection only. Add e2e for Move to Trash from the palette with the outline hidden.
5. ACCEPT.
6. ACCEPT.
7. ACCEPT.
8. ACCEPT. Hide scribbles.hello from the palette (keep the command for tests if they use it).
9. ACCEPT.
10. ACCEPT. Verify in VS Code's source (the bundled VS Code in .vscode-test) what the default tree item aria label is, and report.
11. ACCEPT.
12. ACCEPT.
13. ACCEPT.
14. ACCEPT for scribbles.newScribble (cmd+n / ctrl+n, only when focusedView == scribbles.outline && !inputFocus). For newChildScribble, check the default keymap in the bundled VS Code (grep its workbench JS for the chord) on all three platforms; if anything conflicts, leave it without a key.
15. ACCEPT.
16. ACCEPT.
17. ACCEPT: single quotes everywhere, docs too.
18. ACCEPT.
19. ACCEPT.
20. ACCEPT: this is section 6 of the brief; use the proposed outline and shot list.
21. ACCEPT: section 6.
22. ACCEPT, after reading what M9 changed in the same page.
23. ACCEPT: "Turn On Save Points" (command title, welcome button, docs). Keep the command id.
24. ACCEPT all four.
25. REJECT for now: keep "Outline"; in the docs say "the Scribbles outline" where it could be confused with VS Code's Outline view. The manager will put the Binder question to the user.


---

UX review of Scribbles at HEAD ff75b98. I made no repo changes, ran no git writes and did not run the e2e suite. I reviewed a snapshot of HEAD that I extracted to /private/tmp/claude-501/s/702723154598/scratchpad/ux-m10 (it can be deleted). The review covers the user docs, `package.json` `contributes`, every message, prompt and tree item, the Inspector webview and the status bars. Import (flow 8) only appears as a walkthrough step; the M9 command ids weren't registered yet, so those are placeholders.

Findings, most important first (25):

**1. ONBOARDING: Start Tracking History dead-ends for a writer who has never used git**
- **Where:** `src/core/git/project.ts:146` and `:1176` (`init` refuses without user.name/email), `src/extension/git/gitErrors.ts:38-45`.
- **What the writer sees:** a fresh git (Xcode CLT, git-scm installer) has no identity. The writer clicks Start Tracking History and gets "Set your name and email for git first." The only button is "How to Set Them", which opens the Pro Git book with terminal commands. That is a terminal step for the target user.
- **Change:** on `noIdentity`, show the message "Save points carry your name and email, and git on this computer doesn't know them yet." with the buttons `Enter Name and Email…` and `How to Set Them`.
  - Input 1: prompt "Your name, as it appears on your save points". Prefill it with the OS user name.
  - Input 2: prompt "Your email, stored with your save points. It stays on this computer unless you send save points to a server."
  - Then run `git config`, and retry the command.
  - Lars has to decide `--global` versus local. `--global` touches every repository on the machine. Local means asking again for each project, and `init` has to run before the identity check.
  - Update `docs/git-save-points.md` ("Scribbles tells you how to set them").

**2. ONBOARDING: no `contributes.walkthroughs`**
- **Proposal:** walkthrough `scribbles.gettingStarted`, titled "Get Started with Scribbles", with 7 steps:
  1. **Create a project.** "Turn this folder into a writing project with Draft, Notes and Trash, and start in a first scribble." Button `scribbles.createProject` (plus an `vscode.openFolder` link). Completes on `onContext:scribbles.hasProject`.
  2. **Bring in the notes you have.** "Import a folder of markdown files as scribbles; the originals stay as they are." Button: M9's welcome-view command `Import Markdown Folder…` before a project exists, `Import Markdown…` after. Completes on `onCommand:<id>`.
  3. **Add, arrange and split scribbles.** "Add with +, nest with Alt+Right/Alt+Left, reorder with Alt+Up/Alt+Down or drag, split at the cursor with Cmd+Alt+K (Ctrl+Alt+K)." Button `scribbles.newScribble`.
  4. **Track status, labels and word targets.** "Set them in the Inspector; chapters pass them on to their scenes." Button `scribbles.inspector.focus`. Completes on `onView:scribbles.inspector`.
  5. **Read a chapter as one text.** "Open a chapter or section as Scrivenings, edit across scenes and save each change back to its own file." Button `scribbles.openScrivenings`. Today this fails with nothing selected, so make it fall back to the active editor's scribble, else the Draft section (`compositeCommands.ts:221-237`).
  6. **Keep save points.** "Keep every version of the project and go back to any of them; no git knowledge needed." Button `scribbles.startTrackingHistory`. Completes on `onContext:scribbles.git.ready`.
  7. **Export your manuscript.** "Export the Draft to one markdown file with headings that follow the outline, ready for pandoc (Word, PDF, EPUB)." Button `scribbles.export`.

**3. WORDING: "Undo Last Save Point" rolls back text**
- **Where:** `package.json:307`, `savePointCommands.ts:218-220` and `:234-236`, `docs/git-save-points.md:179`.
- **What the writer sees:** the name reads as "take the save point away". What it does is put every file back to the previous save point. VS Code's own Git "Undo Last Commit" keeps your changes, so the expectation is set the other way.
- **Change:**
  - Title: "Go Back to Previous Save Point".
  - Confirm message: `Go back to 'Y'?`
  - Confirm detail: `This takes out everything written since 'Y' (−1,234 words), including the save point 'X'. It all stays in the history: you can restore it.`
  - Confirm button: `Go Back`.
  - Status text: `The project is back at 'Y'`.

**4. KEYBOARD/CONSISTENCY: palette commands act on a hidden, stale outline selection**
- **Where:** `src/extension/outline/outlineView.ts:133-141` (`targets()` returns `this.selection`, not `visibleSelection`) and `:85-114` (the `scribbles.selection.*` keys come from the same hidden selection). `select()` stops following the editor while the view is hidden.
- **What the writer sees:** with the Explorer sidebar open, while editing Chapter 3, they run "Scribbles: Move to Trash" from the palette. The last scribble selected in the hidden outline (say Chapter 1) goes to the Trash, with only a 5-second status bar text. The same applies to Rename, Move Up/Down, Indent, New Child, Delete Permanently and Remove from Outline. Merge, Export and Scrivenings already guard against this.
- **Change:** when a command is run without an argument, use `visibleSelection`, falling back to the active editor's scribble, as the metadata commands do. Publish the selection context keys from the visible selection only.

**5. DISCOVERABILITY: Word, EPUB or PDF needs hand-written YAML**
- **Where:** `export/exporter.ts:463-494` (Save as Preset). The README promises "a Word document, PDF or EPUB".
- **What the writer sees:** the only route to pandoc is typing `pandoc: { args: [-o, …] }` into `scribbles.yaml`.
- **Change:** after the preset name, show a quick pick.
  - Title: `Save as Preset 'Manuscript'`.
  - Placeholder: "Also turn the markdown into another format with pandoc?"
  - Items: `Markdown only`, `Word document` (description `build/manuscript.docx`), `EPUB e-book`, `PDF` (detail "Needs a LaTeX installation such as TeX Live").
  - The choice writes `pandoc.args: [-o, build/<name>.<ext>]`.

**6. CONSISTENCY: ellipsis on commands that prompt is inconsistent**
- **Where:** `package.json` commands at lines 41, 69, 75, 81, 133, 139, 228 and 313.
- **Problem:** Set Status…, Locate File… and Create Save Point… have the ellipsis, but these prompt for input without one.
- **Change:**
  - Add the ellipsis: `Create Project…`, `New Scribble…`, `New Child Scribble…`, `Rename Scribble…`, `Add Section…`, `Rename Section…`, `Merge Scribbles…`.
  - Drop it from confirm-only `Restore Project to This Save Point…`, which makes it match Empty Trash and Delete Permanently.
  - Update the docs to the new titles.

**7. WORDING: "Manifest" jargon**
- **Where:** the `scribbles.openManifest` title, the tree error item (`outlineProvider.ts:457`) and the buttons in `transaction.ts:97` and `:109`, `projectManager.ts:439`, `exportCommands.ts:273` and `:279`, `exporter.ts:83` and `:268`.
- **What the writer sees:** the message text says "scribbles.yaml" while the button says "Open Manifest".
- **Change:**
  - Palette title: `Open Project File (scribbles.yaml)`.
  - Buttons: `Open scribbles.yaml`.
  - Also make `metadataCommands.ts:408` "Added status 'x' to scribbles.yaml" say "…to the project", matching line 386.

**8. MENU: palette clutter and missing `when` clauses**
- **Change:**
  - `createProject`: `workbenchState != empty && (!scribbles.hasProject || workspaceFolderCount > 1)`.
  - `startTrackingHistory`: `scribbles.hasProject && scribbles.git.state == noRepo`.
  - `createSavePoint`, `undoLastSavePoint`, `getLatestChanges`, `refreshSavePoints`: `scribbles.hasProject && scribbles.git.ready`.
  - `scribbles.hello` ("Show Version", visible even with no folder): hide it or drop it.
  - Optionally gate `undoSplitOrMerge` with a context key.

**9. MENU: scribble context menu is fragmented into 9 groups**
- **Where:** `package.json` `view/item/context`.
- **Problem:** about 10 items with 8 separators, and Rename sits alone after Metadata.
- **Change:** regroup to:
  - `1_open` Open as Scrivenings
  - `2_new` New Scribble…, New Child Scribble…
  - `3_edit` Rename Scribble…, Move ▸, Metadata ▸
  - `4_structure` Split by Headings…, Merge Scribbles…, Import Markdown Here… (M9)
  - `5_output` Export Selection…, Show Earlier Versions…
  - `9_trash` Move to Trash
- **Also:** hide Move ▸ for trashed scribbles (`package.json:791`, regex `^scribble(?!.*\btrashed\b)`). Indent inside the Trash is meaningless.

**10. ACCESSIBILITY: status and label are not in the tree item's accessible name; the label is colour only**
- **Where:** `outlineProvider.ts:375-430`.
- **Problem:** there is no `accessibilityInformation`. A screen reader hears only title and description, because the markdown tooltip isn't read. For excluded scribbles, `disabledForeground` replaces the label colour, so the label is visible nowhere.
- **Change:** set `item.accessibilityInformation = { label: "The Storm, status Draft, label POV Anna, 350 of 1,000 words, excluded from export" }`, adding "file missing" where it applies.
- **Note:** my claim about the default aria label comes from memory of VS Code's tree code; I didn't verify it.

**11. WORDING: "Saved 4 min ago" collides with Cmd+S saving**
- **Where:** `git/gitStatusBar.ts:81-83`, `docs/git-save-points.md:99`.
- **Change:** `$(history) Save point: 4 min ago`, or `$(history) Autosave: 4 min ago` when the latest entry is an autosave.

**12. DISCOVERABILITY: save points are invisible until turned on**
- **Where:** the Save Points view is collapsed (`package.json:380`), and the status bar item hides unless git is ready (`gitStatusBar.ts:72`).
- **Change:** in the `noRepo` state, show `$(history) No save points` with the tooltip "This project keeps no history yet. Click to turn on save points." and the command `startTrackingHistory`. Hide it when git is disabled or the workspace is untrusted.

**13. WORDING: a needed instruction lives in a 5-second status bar text**
- **Where:** `versionCommands.ts:213-215`.
- **What the writer sees:** after Restore This Version, "…; save it to keep it" disappears after 5 seconds.
- **Change:** use `showInfo('Restored \'The Storm\' as it was in \'Finished chapter 3\'. Save it to keep it, or press Cmd+Z (Ctrl+Z) to take it back.')` with a `Save` button.

**14. KEYBOARD: no shortcut to add scribbles**
- **Problem:** the most frequent outline action needs the palette or the mouse.
- **Change:**
  - `scribbles.newScribble`: `cmd+n` / `ctrl+n`, when `focusedView == scribbles.outline && !inputFocus`. This mirrors Scrivener's Cmd+N and only overrides New File while the outline has focus.
  - `scribbles.newChildScribble`: `cmd+alt+n` / `ctrl+alt+n`. I couldn't check this one against the default keymap offline, so verify it in Keyboard Shortcuts.
  - Add "Enter: open" and "Scribbles: Focus on Outline View" to the keyboard table in `docs/outliner.md`.

**15. KEYBOARD/MENU: Restore Project and Compare with Current are not in the palette**
- **Where:** `package.json:634` and nearby (`when: false`). The UX conventions say every action is reachable from the palette.
- **Change:** without an argument, show a quick pick of save points: "Scribbles: Restore Project to Save Point…" and "Scribbles: Compare Save Point with Current…".

**16. DISCOVERABILITY: the Inspector's Label field is a dead end in a new project**
- **Where:** `inspectorState.ts:135-147`. `labels: []` is the default, so the field offers only Inherit and No label.
- **Change:** add a final option `New Label…` that runs `scribbles.newLabel` and applies the result to the selection, as the quick pick already does.

**17. CONSISTENCY: titles are quoted two ways**
- **Single quotes:** split, merge, undo, Scrivenings, export.
- **Double quotes:** `metadataCommands.ts:144`, `:336`, `:346`; `fileCommands.ts:105`, `:117`; `savePointCommands.ts:134`, `:218-219`, `:235`, `:333`, `:356`; `versionCommands.ts:129`, `:133`, `:214`; `gitCommands.ts:156`; `savePointsView.ts:66`, `:348`, `:377`; `gitStatusBar.ts:89`, `:106`; `core/git/project.ts:157`, `:159`.
- **Change:** standardise on VS Code's `'The Storm'` and update the docs to match.

**18. WORDING: unsaved-changes refusals name files and offer no Save button**
- **Where:** `mergeCommands.ts:160`, `fsUtil.ts:88`, `undo.ts:179`, `scribbleCommands.ts:746`, `splitCommands.ts:132`.
- **Problem:** they say `the-storm.md has unsaved changes` where the writer thinks in titles.
- **Change:** for example, "'The Storm' has unsaved changes. Save it, then merge again; Scribbles changed nothing." with a `Save` button (`Save All` when several files are involved).

**19. DOCS: user docs send writers to an agent guide**
- **Where:** `docs/getting-started.md:42` links `agents/manifest-schema.md`. The `docs/manifest-reference.md` that the plan lists doesn't exist, and there is no settings reference.
- **Change:** add a user-facing `docs/manifest-reference.md` that includes the 5 settings, and repoint the link.

**20. DOCS: README is not ready for a first release**
- **Gaps:** no screenshots, Marketplace `icon` or `keywords`. No install or requirements section. Development takes half the page. No keyboard summary or settings.
- **Proposed outline:**
  1. Pitch plus hero shot.
  2. Why Scribbles (4 bullets).
  3. Features grouped (Outline, Metadata & targets, Split/merge, Scrivenings, Export, Save points, Import).
  4. Getting started (install, open folder, Create or Import, walkthrough).
  5. Requirements (VS Code 1.140+; git optional; pandoc optional; LaTeX for PDF).
  6. Keyboard shortcuts.
  7. Settings.
  8. How your files are stored.
  9. Limitations (one project per folder, Scrivenings doesn't reorder, untrusted-workspace limits, no .scriv import).
  10. Documentation.
  11. Development (short, or moved to CONTRIBUTING).
  12. Licence and notices.
- **Screenshots:**
  1. Hero: `test/e2e/fixtures/export` ("The Lighthouse") with the labels and statuses from the `metadata` fixture. Shows nested outline, status icons, POV colours, `350 / 1,000 words`, the Inspector with an inherited hint and both status bar items.
  2. Scrivenings on `fixtures/composite` Chapter One: dimmed markers with title and status decorations, outline following the cursor.
  3. GIF of Cmd+Alt+K on `fixtures/split`: new scribble in the outline, notification with Undo.
  4. Export… quick pick with presets (`fixtures/export`) next to the generated docx.
  5. Save Points view with named points and `+345 words`, plus the Show Earlier Versions diff with Restore This Version. This needs a scripted history.
  6. Set Label quick pick with colours and "Inherit (currently: …)".

**21. DOCS: CHANGELOG reads as a development log**
- **Where:** `CHANGELOG.md:13` and on ("Extension scaffold with a `Scribbles: Show Version` command").
- **Change:** condense it into a user-facing `0.1.0` "Added" list per feature.

**22. DOCS: getting started misleads about existing files**
- **Where:** `docs/getting-started.md:10` says the folder "may be empty or already contain files".
- **Problem:** existing root markdown files silently stay out of the outline.
- **Change:** say so and point to Import. Check against M9's edit of the same page. Also widen "Next:" to Metadata, Scrivenings, Export and Save points.

**23. WORDING: "Start Tracking History" versus everything else saying "save points"**
- **Problem:** the setting says "Turn on save points" and the messages say "Save points are turned off".
- **Change:** `Turn On Save Points` for the command and welcome button, and heading "Turn on save points" in the docs. Low priority.

**24. NIT (four small text and menu fixes)**
- `exporter.ts:172` and `:190`: "Reveal in Explorer" → "Reveal in Explorer View". On Windows "Explorer" reads as File Explorer.
- `exportCommands.ts:90`: quick pick item "Export Selection" → "Export Selection…", since it opens a save dialog like "Export Sections…".
- `scribbleCommands.ts:752`: "You cannot undo this." is untrue with save points on. Say "Save points made before keep them" when history is on.
- `package.json:923` (`editor/title/context`): Reveal in Outline and Show Earlier Versions appear on any `.md` tab and then error. Gate them with a scribble-URI context key, using `resource in …`.

**25. NIT: the view name "Outline" clashes with VS Code's built-in Outline view in the Explorer**
- **Options:** keep it and write "the Scribbles outline" in the docs, or rename it "Binder" (Scrivener's term, but a large docs change). That's your call.

Not verified: VS Code default keybinding conflicts (no default keymap was available offline) and the default tree aria-label behaviour (from memory). The first-run flow was reviewed in code only, not in a running VS Code.
```

## Tussenkomsten

### Een backlog

Tijdens de fixronde van M9 vroeg Lars naar wikilinks. Hij besliste ze uit te
stellen tot na v0.1.0 en vroeg om een document voor uitgestelde ideeën; zie het
verslag van M9 en `docs/backlog.md`. Tijdens M10 kwam er een tweede idee bij:

> One more for the backlog: a workflow (and format) for revising and commenting
> on text.

De manager schreef het uit als idee, met een voorstel voor een formaat
(CriticMarkup) en de open vragen, en vroeg of hij mocht committen. Lars:

> Commit it

### `git add -u`

De commit bleef leeg. De implementatie-agent had het niet-gecommitte bestand van
de manager meegenomen in een van zijn eigen commits, hoewel zijn opdracht
uitdrukkelijk zei om alleen bestanden op pad te stagen. Hij gebruikte
`git add -u`, dat elk gewijzigd bestand meeneemt. De commit was nog niet
gepusht, dus herschrijven mocht. Bericht van de manager, letterlijk:

```text
Your commit 4fd4f19 "Rename Undo Last Save Point to Go Back to Previous Save Point" includes docs/backlog.md, which was the manager's uncommitted change, not yours. Fix it before you do anything else: if 4fd4f19 is still HEAD, run `git reset --soft HEAD~1`, then `git restore --staged docs/backlog.md`, then commit your own files again with the same message and trailer. Leave docs/backlog.md modified and unstaged; the manager commits it. Your other unstaged work stays as it is. If 4fd4f19 is no longer HEAD, stop and tell the manager instead of rewriting. Then tell me in one line how the file got staged (commit -a, a glob, a path list?) so it doesn't happen again, and carry on with the brief.
```

### De verbruikslimiet

Kort daarna bereikte de sessie opnieuw de verbruikslimiet, met de agent midden
in de documentatieronde. Na de reset om vier uur 's ochtends gaf Lars:

> Ok, continue with M10

De agent had het stagen intussen hersteld. De manager committe het backlog-idee
en hervatte dezelfde agent. Bericht, letterlijk:

```text
The usage limit has reset. Continue M10 from where you stopped, with the same brief and rules. Since then the manager committed docs/backlog.md as 776263f; nothing else changed and the tree is clean (HEAD 776263f). You were in the docs pass, about to fix claims that are off (import copy/move, the Delete key on Mac, Scrivenings headings, the export header). If you didn't answer my earlier question, include in your report how docs/backlog.md got staged into your commit. No e2e is running now; check pgrep before each run as before. Finish with the report as the brief specifies.
```

## Resultaat

33 commits: 23 voor de bevindingen uit de UX-review, tien voor icoon,
rondleiding, packaging, release en documentatie. De belangrijkste:

- **Identiteit voor git.** Een git die net geïnstalleerd is, kent geen naam en
  e-mailadres, en een schrijver liep daar vast op een verwijzing naar
  terminalcommando's. Nu vraagt Scribbles beide en laat de schrijver kiezen:
  voor alle projecten op deze computer of alleen voor dit project. Globale
  instellingen worden nooit geschreven zonder die keuze, en een e-mailadres
  wordt nooit geraden.
- **Commando's werken op wat de schrijver ziet.** Een commando uit het
  commandopalet werkte op de selectie in de outline, ook als die verborgen was
  en de schrijver al lang iets anders deed. Nu telt alleen de zichtbare
  selectie, anders de scribble in de actieve editor.
- **Taal.** Overal enkele aanhalingstekens, een beletselteken bij elk commando
  dat iets vraagt, `scribbles.yaml` in plaats van "manifest", "Turn On Save
  Points" in plaats van "Start Tracking History", "Go Back to Previous Save
  Point" in plaats van "Undo Last Save Point".
- **Toegankelijkheid.** Elke scribble in de outline heeft een toegankelijke naam
  met titel, status, label en woorden. De agent controleerde in de broncode van
  VS Code dat een markdown-tooltip nooit wordt voorgelezen.
- **Rondleiding** in zeven stappen, met een knop per stap.
- **Release-workflow:** op een tag `v*.*.*` controleert hij de versie, haalt hij
  de releasenotes uit de CHANGELOG, draait hij alle tests en maakt hij een
  GitHub-release met de VSIX.

930 unit tests, 243 e2e-tests, coverage 98,9%.

Eén criterium haalde de agent niet: vijf groene e2e-runs na elkaar. Telkens
faalden dezelfde paar tests, die afhangen van de focus van het testvenster of
van auto-save. De agent las de inactiviteitstijd van het systeem uit: nul
seconden, Chrome op de voorgrond. Lars werkte aan dezelfde Mac, en elk venster
dat hij aanklikte, nam de focus van het testvenster over. 's Nachts waren de
runs groen geweest. De agent weigerde de focus te stelen om de test te forceren
en verhoogde geen time-outs. De manager controleerde dat de tests in kwestie in
M10 niet gewijzigd waren en liet CI beslissen, waar de tests draaien op een
virtueel scherm dat niemand gebruikt: groen, 242 tests.

## Review

QC-brief, letterlijk:

```text
You are the QC reviewer for milestone M10 (polish and release) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a Scrivener-style outliner for plain markdown files. M10 is the last milestone before the v0.1.0 release. This is a read-only review. Do not edit repo files, do not commit, do not push, do not install anything, and do NOT run the e2e suite. Unit tests, `npm run package` and scratch scripts are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m10/. Never run git commands that write.

Read AGENTS.md, docs/agents/ux-conventions.md, docs/agents/release.md, and the brief the implementation agent worked from: /private/tmp/claude-501/s/702723154598/scratchpad/brief-M10.md (it includes the UX review with the manager's ACCEPT/REJECT notes). The milestone is the 33 commits in `git log f3f8cbf..e4a2f4e` (776263f on top is a backlog note, not part of the review).

Review in this order, most important first:

1. **Regressions from the UX changes.** Several commits changed which items commands act on (visible selection, else the active editor's scribble), the `when` clauses that hide commands in the palette and menus, keybindings, and the wording of refusals. Look for a command that now acts on the wrong scribbles, a command hidden where it works or shown where it fails, a keybinding that fires while typing (in an editor, the Inspector webview, a quick input or the tree's type-to-filter) or that clashes with VS Code defaults on macOS, Windows or Linux, and a refusal that lost information.
2. **Git identity.** It must never write global git config without the writer's explicit choice, never guess an email, and write the repository config before the first commit. Check the input validation, what happens on Escape at each step, the outer repository case (Scribbles inside a larger repository, where "this project only" would write to that repository's config), and that no test can touch the real ~/.gitconfig.
3. **The installed extension.** Run `npm run package` and inspect the VSIX (unzip it into qc-m10/). Everything the extension loads at runtime must be in it: webview scripts and styles, codicons, the walkthrough pages, media referenced from package.json. Nothing that doesn't belong: fixtures, sources, maps, secrets, the .vscode-test folder. Check activation events and every path in package.json against the VSIX content.
4. **Release workflow.** .github/workflows/release.yml and scripts/changelog-section.mjs: what a tag that doesn't match package.json does, a missing CHANGELOG section, script injection through the tag name or the notes, the permissions, and whether the VSIX file name it uploads is the one `npm run package` produces. Also the CI artifact step in the main workflow.
5. **Walkthrough.** Each step's completion event must actually fire for a writer who does the step in another way (from the outline instead of the button, say). Commands linked from the pages must exist and work without arguments.
6. **Docs.** README, getting-started, manifest-reference and the other docs against the code: command titles, settings names and defaults, keybindings, menu locations. A first-time reader following the README must not hit a step that doesn't match the product.
7. **Accessibility.** The accessible names on tree items and the Inspector's controls.

Report at most 12 findings, most severe first. Each finding gets a severity (data loss, wrong action, security, broken in the installed VSIX, misleading, nit), where it is (file:line), what goes wrong for the writer, a proof (a script, a VSIX listing, a precise trace through the code, or a quote from VS Code's source), and the concrete fix. Prefer findings a writer would hit. After the findings, add a short "Out of scope" list for things worth doing later that are not M10 defects.
```

Negen bevindingen. De manager controleerde de eerste zelf in de code.

- **Toetsen in de outline troffen de verkeerde scribble.** Na Delete Permanently
  in de Trash is de selectie leeg, maar de focus blijft in de outline. Een
  tweede druk op Delete stuurde dan de scribble waarin de schrijver aan het
  typen was naar de Trash. Een regressie, rechtstreeks uit de fix voor
  "commando's werken op wat de schrijver ziet": de terugval naar de editor was
  bedoeld voor het commandopalet, niet voor toetsen in de outline.
- **Een belofte die niet altijd klopte.** De bevestiging van Delete Permanently
  zei dat eerdere save points de tekst bewaren. Voor tekst die na het laatste
  save point geschreven is, klopte dat niet.
- **"Alleen dit project" schreef in een grotere repository.** Wie zijn boek in
  een bestaande repository bewaart, bijvoorbeeld naast de code van een website,
  kreeg de naam en het e-mailadres in de instellingen van die hele repository.
- **De documentatielinks gaven een 404.** De repository is privé, dus elke link
  in de extensie naar de documentatie op GitHub werkt alleen voor wie toegang
  heeft.
- **Te veel rechten in de release-workflow.** Elke stap, ook elke
  npm-afhankelijkheid en de VS Code-versie van de e2e-tests, kon het token met
  schrijfrechten lezen.
- Verder: _New Label…_ als optie in een keuzelijst (met de pijltjestoetsen open
  je die per ongeluk), commando's in het palet die meteen faalden, stappen van
  de rondleiding die zichzelf afvinkten, en twee kleinigheden.

Eén bewering van de reviewer klopte niet: hij meende dat de parser ids met een
`$` niet weigerde. De agent toonde aan dat een andere functie dat doet, met
bestaande tests.

Over de 404's besliste Lars. De manager legde drie opties voor: de repository
publiek maken, de documentatie in de VSIX meeleveren, of privé blijven en later
beslissen. Lars koos het laatste. Even later vroeg hij:

> You do not publish in vscode marketplace yet? I would like to wait until I
> have tried the extension in real life.

Dat stond niet gepland: de release is een VSIX bij een GitHub-release in de
privérepository. Publiek gaan en publiceren in de Marketplace staan nu samen in
de backlog, met het citaat erbij.

## Fixronde

Fixbrief, letterlijk:

```text
QC fix round for M10. A reviewer checked your 33 commits; the manager confirmed finding 1 in the code. Fix the findings below, one commit per finding (a nit commit may group the nits), each with a regression test that fails without the fix where a test is possible. Same rules as before: stage by explicit path only, no push, no install, check `pgrep -f "\.vscode-test"` before every e2e run, don't touch docs/proces/ or docs/backlog.md.

About e2e on this Mac: the focus-dependent tests fail while the user works at the machine. CI (xvfb) was green on 776263f with 242 passing. Run the suites you touched locally; for the full suite, one green or focus-only failures are enough, and say which. The manager decides from CI.

1. **Outline keys fall back to the active editor (wrong action, regression from 8b5f668).** With focus in the outline and an empty selection (after Delete Permanently filters the selection, or after Escape runs list.clear), Delete, F2, Alt+arrows and Cmd/Ctrl+Alt+N act on the active editor's scribble. A second Delete in the Trash trashes the scribble the writer is typing in. Rule: a keybinding scoped to the outline acts only on the visible selection, never on the editor. Pass an argument from those keybindings (for example `"args": "outlineKey"`) and let `targets()` return only the visible selection for it; with nothing selected the command refuses as before M10 ("Select the scribbles…"). New Scribble (Cmd/Ctrl+N) keeps working with an empty selection. E2E: empty selection, outline focused, an editor open on a scribble, run the keybinding command with its argument: nothing moves.

2. **Delete Permanently and Empty Trash promise that save points keep the text.** "Save point made before keep it" is false for text written after the last save point or autosave. When save points are on, capture an autosave of the project before deleting, the same way `restoreTo` captures the tree first, so the claim holds. If the capture fails or save points are off, the detail says "You cannot undo this." Keep the claim exact: the text is in the history, not "undoable"; say where to find it (Restore from a save point). Unit test in core for the capture; e2e that the deleted text is in the commit before the delete.

3. **"Only this project" writes the larger repository's config.** With an approved outer repository, `git config --local` lands in `<outer>/.git/config` and applies to every commit there. When the project uses an outer repository, label the choice "Only the repository in '<top folder name>'" with a detail saying it covers everything in that repository. Update docs/git-save-points.md. Unit test against an outer repository.

4. **Web links while the repository is private.** Don't change anything for this one: the manager is asking the user whether the repository goes public before the release. You'll get a follow-up.

5. **Release job gives a write token to every step.** Split release.yml into a `build` job (`permissions: contents: read`, checkout with `persist-credentials: false`, all checks, e2e, package, upload the VSIX as an artifact) and a `release` job (`needs: build`, `permissions: contents: write`, no checkout of code that runs, download the artifact, extract the notes, `gh release create --verify-tag`). The notes extraction may stay in the build job and travel as an artifact, or run in the release job from a checkout with `persist-credentials: false` that runs no npm install; your call, keep the tag check and missing-section check failing before the e2e run. Also set `persist-credentials: false` in the main CI workflow's checkout. Update docs/agents/release.md.

6. **New Label… as an option of the native select.** Arrowing a closed select on Windows and Linux fires `change` and opens the input box. Make New Label… a codicon button next to the Label select with an aria-label ("New label"), and remove the option. Also check whether the manifest parser really refuses label and status ids starting with `$` (decision B49 says it does; the reviewer says `parse.ts:194` doesn't). If it doesn't, make it refuse them with a clear message.

7. **Palette `when` clauses and `targets()` disagree.** With a section selected in the visible outline and a scribble in the active editor, the palette offers Move to Trash, Indent/Outdent and New Child Scribble, which then fail; Restore from Trash and Delete Permanently are hidden for a trashed scribble in the active editor although they work there. Rule: the active editor counts only when the visible outline has no selection. Tighten the clauses to the form `scribbles.selection.<x> || (!scribbles.selection.any && scribbles.activeEditorIsScribble…)`, add the context keys this needs (including one for an active editor's scribble in the Trash), and make `metaTargets` follow the same rule as `targets()`. E2E for one case each way.

8. **Walkthrough completion events miss common routes.** `onView:` fires only on a visibility change, so the Inspector step can tick before the writer does anything. Add `onCommand:scribbles.inspector.focus` (and the status and label commands) to the Inspector step, `onCommand:scribbles.importMarkdownHere` to Import, and `onCommand:scribbles.exportSelection` to Export. Keep `onView:` only if it can't tick the step on its own at creation time; otherwise remove it. Extend the Walkthrough e2e suite.

9. **Nits.** The Save Points welcome button "Create Save Point" needs the ellipsis (`package.json:474`). docs/getting-started.md lines 5 and 48 still say "the manifest".

Report back with the commit list, per finding what changed and how it's tested, the verification tally, and anything you couldn't verify.
```

Acht fix-commits, één per bevinding, met de kleinigheden samen:

- `63f0425` Keep the outline's keys off the scribble in the editor
- `db40949` Keep the project in an autosave before deleting permanently
- `1395d88` Name the larger repository when offering to keep the identity there
- `ba30685` Give the release's write token only to the job that publishes
- `1d1783d` Make New Label a button next to the Inspector's Label field
- `1a5b7cf` Count the active editor in the palette only when nothing is selected
- `25a87c0` Tick walkthrough steps on every common route, never on their own
- `dff5dff` Fix an ellipsis and three "manifest"s left in the getting started
  doc

- **Toetsen in de outline** geven een argument mee en werken alleen nog op de
  zichtbare selectie. Is die leeg, dan weigert het commando, zoals voor M10.
- **Voor een definitieve verwijdering** maakt Scribbles eerst een autosave van
  het project, als save points aan staan. De bevestiging zegt dan waar de tekst
  terug te vinden is. Lukt dat niet, dan staat er "You cannot undo this."
- **De release-workflow** heeft twee jobs: een job zonder schrijfrechten die
  test en verpakt, en een kleine job die alleen de release maakt. De checkouts
  bewaren geen token meer.
- **Commando's in het palet** volgen één regel: de actieve editor telt alleen
  als er in de zichtbare outline niets geselecteerd is.

937 unit tests, coverage 98,9%. CI groen met 247 e2e-tests.

## Release

De manager maakte de release zelf, volgens de stappen in
`docs/agents/release.md`: de versie naar 0.1.0 in `package.json`, een commit
`Release v0.1.0` (`8e73b0c`), een tag `v0.1.0`, en de tag gepusht.

De release-workflow draaide voor het eerst. De build-job controleerde de tag
tegen `package.json`, haalde de releasenotes uit de CHANGELOG en draaide alle
tests (247 e2e-tests, groen). Daarna maakte de release-job op GitHub de release
"Scribbles 0.1.0", met `scribbles-0.1.0.vsix` (294 KB) als bijlage. De manager
downloadde die VSIX van de release en installeerde ze in een afgezonderd VS
Code-profiel, los van Lars' eigen installatie: `lars-derichter.scribbles@0.1.0`,
21 bestanden.

Niet gepubliceerd in de Marketplace, en de repository blijft privé.

## Reflectie

- De ernstigste bevinding kwam uit een UX-fix. Het probleem was echt (een
  commando werkte op een verborgen selectie), de oplossing was redelijk (val
  terug op de editor), maar ze gold ook op een plek waar niemand aan dacht: een
  toets in een outline met een lege selectie. Een kleine wijziging aan wie een
  commando treft, raakt elke weg naar dat commando: menu, palet, toets.
- De tweede bevinding toont hoe een geruststellende tekst zelf een fout kan
  zijn. "Save points keep it" klonk vriendelijker dan "You cannot undo this",
  maar was alleen waar onder een voorwaarde die de code niet controleerde. De
  fix maakt de zin waar in plaats van hem te verzachten.
- Een agent die zijn opdracht kent, kan ze toch breken. "Stage alleen op pad"
  stond in de brief, en `git add -u` voelde voor de agent waarschijnlijk als
  hetzelfde. Dat het opviel, kwam doordat de manager een eigen commit maakte en
  die leeg bleef. Een regel in een brief is geen garantie; een controle achteraf
  wel.
- De falende e2e-tests waren een les in bewijs. De agent had een verklaring
  (Lars werkte aan de Mac) en mat ze (inactiviteitstijd nul). Toch was die
  verklaring alleen aanvaardbaar omdat een onafhankelijke omgeving (CI)
  hetzelfde codeniveau groen testte. De echte fix, tests die geen focus nodig
  hebben, staat in de backlog.
- Lars greep op het juiste moment in. De vraag over de Marketplace legde een
  aanname bloot die nergens stond uitgeschreven: een "release" kan voor iemand
  ook "publiek" betekenen. Het plan zei "GitHub releases", maar dat het om een
  privérepository ging, was nooit expliciet besproken.
