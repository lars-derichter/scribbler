# Screenshot shot list

The images in this folder are made by `npm run screenshots`
(`scripts/screenshots.mjs`). Run it again after a change that shows in one of
them, look at every image, and commit them. `npm run screenshots -- zen links`
takes only the shots named.

The script builds this repository's VSIX and installs it with Scribbler Theme
(from the Marketplace, or `SCRIBBLER_THEME_VSIX=<file>`) in a throwaway VS Code
profile. Every shot starts its own VS Code on a fresh copy of the demo project
in `scripts/screenshots/project/`, "The Lighthouse", with Scribbler Paper,
Courier Prime at 16 px and the project's wrap width of 76. The project gets a
history of four save points made with git, dated from three days to 40 minutes
back; the earlier versions of four scribbles are in
`scripts/screenshots/history/`. Window 1280×800; stills are lossless WebP at 2×,
or lossy when a lossless file would pass 600 KB.

Needs macOS, the installed VS Code (`VSCODE_APP` overrides the app), Courier
Prime, `cwebp` and `img2webp` (MacPorts `webp`), `ffmpeg`, `pandoc` and git. Not
run in CI.

| File                | Shows                                                                                                                                       | Used in                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `hero-outline.webp` | The whole outline with statuses, label colours and a word target, the Inspector on _The Keeper_ (inherited values), status bar              | README top, `outliner.md`                     |
| `set-label.webp`    | Set Label… on _The Keeper_: Inherit (currently: POV Anna from Arrival), No label, the labels, New Label…                                    | README Metadata, `metadata.md`                |
| `word-count.webp`   | The context menu of Notes with Add Section to Word Count (a custom menu), the Inspector's project overview: the words in Draft              | README Metadata, `metadata.md`                |
| `split.webp`        | Animated: the cursor before `## Morning` in _The Return_, Split at Cursor, _Morning_ in the outline, the Undo notification                  | README Split and merge, `split-and-merge.md`  |
| `scroll.webp`       | _Arrival_ and its scenes in the Scroll, marker lines with title, status and label, the outline following the cursor                         | README The Scroll, `scroll.md`                |
| `export.webp`       | The Export… quick pick with presets and the Exports view, beside a Quick Look render of the Word document the Manuscript (Word) preset made | README Export, `export-and-pandoc.md`         |
| `save-points.webp`  | The Save Points view with times and word changes, an earlier version of _The Keeper_ in a diff, Restore This Version                        | README Save points, `git-save-points.md`      |
| `review.webp`       | CriticMarkup in _The Storm_, coloured, and the Review view listing the changes and the comment                                              | README Revising and commenting, `review.md`   |
| `links.webp`        | The titles Scribbler suggests after `[[` in _The Letter_                                                                                    | README Links, `links.md`                      |
| `zen.webp`          | _The Boat_ in Zen mode: the centred page, no scrollbar, ruler or border                                                                     | README Set up for writing, `writing-setup.md` |
| `import.webp`       | A folder of notes imported into Notes: the new scribbles nested in the outline, the notification with Undo                                  | README Import, `import.md`                    |
