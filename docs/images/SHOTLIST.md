# Screenshot shot list

Six images for the README. They are referenced there inside HTML comments, so
the README renders cleanly until they exist: once an image is in this folder,
remove the `<!--` and `-->` around its line in `README.md`.

General setup for every shot:

- Work on a copy of the fixture, never on `test/e2e/fixtures/` itself:
  `cp -R test/e2e/fixtures/<name> ~/scribbler-shots/<name>`.
- Install the release VSIX in a separate profile, so your own extensions and
  settings stay out of the picture:
  `code --user-data-dir ~/scribbler-shots/user --extensions-dir ~/scribbler-shots/ext --install-extension scribbler-<version>.vsix`,
  then open the copy with the same two options.
- Window 1280×800 at 2× (Retina), theme **Light Modern** (or **Dark Modern**,
  but the same for all six), font size 14, minimap and breadcrumbs off.
- Close panels that are not part of the shot. Save as PNG (the split shot as
  GIF), cropped to the window, and keep each under about 500 KB.

| #   | File               | README section                  |
| --- | ------------------ | ------------------------------- |
| 1   | `hero-outline.png` | Top, under the pitch            |
| 2   | `set-label.png`    | Features › Metadata and targets |
| 3   | `split.gif`        | Features › Split and merge      |
| 4   | `scroll.png`       | Features › The Scroll           |
| 5   | `export.png`       | Features › Export               |
| 6   | `save-points.png`  | Features › Save points          |

## 1. `hero-outline.png`

**Shows:** the whole Scribbler sidebar on a real-looking novel. A nested outline
with status icons in label colours, a scribble with a word target showing
`350 / 1,000 words`, the Inspector with an inherited value and its "Inherited
from …" note, and both status bar items (word count and save points).

**Setup:**

1. Copy `test/e2e/fixtures/export` ("The Lighthouse: A Novel").
2. In its `scribbler.yaml`, delete the presets `Into the draft`, `Into git`,
   `Hidden folder` and `Through a link` (test cases, not for the picture), and
   paste the `statuses` and `labels` lists from
   `test/e2e/fixtures/metadata/scribbler.yaml`.
3. Open the project. Give _Arrival_ the label POV Anna and status Draft; give
   _The Boat_ a word target of 1000 and write until it has about 350 words. Give
   _The Storm_ the label POV Ben and status Revised.
4. Turn on save points and make one named `Start`. Take the shot within a
   minute, while the status bar shows `Save point: just now` (the name `Start`
   is only in its tooltip).
5. Expand every node, select _The Keeper_ (it inherits POV Anna from _Arrival_),
   and open it in the editor.

## 2. `set-label.png`

**Shows:** the Set Label… quick pick with the label colours, "No label", "New
Label…" and the "Inherit (currently: …)" item.

**Setup:** the project from shot 1. Right-click _The Keeper_, choose **Metadata
› Set Label…**, and take the shot with the quick pick open. Crop to the quick
pick and the outline beside it.

## 3. `split.gif`

**Shows:** Split at Cursor. The cursor sits before a heading in the middle of a
scribble, Cmd+Alt+K is pressed, the new scribble appears in the outline right
after the old one, and the notification offers Undo.

**Setup:** copy `test/e2e/fixtures/split`, open _Long Chapter_ and put the
cursor at the start of the line `## Second Part`. Record 5 to 8 seconds at 10 to
15 frames per second (Kap, or `ffmpeg` from a screen recording), with the
outline and the editor in frame. Show the key press with a key-cast overlay or
in the caption.

## 4. `scroll.png`

**Shows:** a chapter in the Scroll: the dimmed marker line before each scene
with its title and status after it, text running across two scenes, and the
outline following the cursor.

**Setup:** copy `test/e2e/fixtures/composite`. Right-click _Chapter One_ and
choose **Open as Scroll**. Put the cursor in the second scene, so the outline
selects it. Hide the Inspector (collapse it) to give the editor room.

## 5. `export.png`

**Shows:** the Export… quick pick with presets, next to the Word document that a
preset with a pandoc step made.

**Setup:** the project from shot 1, with pandoc installed. Run the preset
`Manuscript docx` once, open `build/manuscript.docx` in Word (or Pages) and put
that window beside VS Code. Then run **Scribbler: Export…** and take the shot
with the quick pick open. Two side-by-side window shots joined into one image
are fine.

## 6. `save-points.png`

**Shows:** the Save Points view with several named save points, each with how
long ago it was and its word change (`+345 words`), and an earlier version of a
scribble in a diff with **Restore This Version** in the editor title.

**Setup:** this needs a short history. In the project from shot 1:

1. Make the save point `First draft of Arrival` after adding about 300 words to
   _The Boat_.
2. Rewrite a paragraph of _The Storm_, make `Storm rewritten`.
3. Delete a few sentences of _The Keeper_, make `Cut the keeper's backstory`.
4. Expand the Save Points view (collapse the Inspector).
5. Right-click _The Keeper_, choose **Show Earlier Versions…** and pick the
   oldest save point, so the diff opens.

The times read "just now" when it is all made at once. For a more natural view,
make the save points over a writing session.
