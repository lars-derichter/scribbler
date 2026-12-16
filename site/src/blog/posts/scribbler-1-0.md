---
title: Scribbler 1.0
description: The first full version of Scribbler, a VS Code extension for writing novels, theses and other long texts in plain markdown.
date: 2026-12-16
---

Scribbler 1.0 is out. It turns VS Code into a place to write a novel, a thesis
or any other long text: every scene or section is its own markdown file, and an
outline in the sidebar holds them together.

I made it because I love
[Scrivener](https://www.literatureandlatte.com/scrivener/overview), but
sometimes it is more than I need. I also wanted my text in plain markdown files
that any editor, sync service or git can read, without exporting it first. If
you stop using Scribbler tomorrow, your writing is still there, in files you can
open anywhere.

![The Scribbler view in VS Code with a nested outline, the Inspector below it and a scene in the editor](/docs/images/hero-outline.webp)

## From first notes to manuscript

You can nest and reorder your scenes in [the outline](/docs/outliner/), give
them a status and a word target, and link them to your notes. A scene that grew
too long can be [split at the cursor](/docs/split-and-merge/). To read or edit a
whole chapter, open it in [the Scroll](/docs/scroll/): it shows the scenes as
one text, and what you change goes back into the right file.

[Save points](/docs/git-save-points/) keep a history of the project, so you can
cut a chapter and still get it back next month. They use git, but you never have
to type a git command.

## What is new since 0.3

**A setup for prose.** VS Code is made for writing code, and it looks that way.
When you create a project, Scribbler now offers
[a setup for writing](/docs/writing-setup/): a typewriter or book typeface, a
quieter editor, a theme and a spelling language. Your other folders stay as they
are. Zen mode and typewriter scrolling are a keystroke away.

![A scene in Zen mode: the page centred in Courier Prime, with nothing beside it](/docs/images/zen.webp)

**Straight to Word, EPUB or PDF.** Pick a format when you
[export](/docs/export-and-pandoc/), and the document appears in the new Exports
view. [Pandoc](https://pandoc.org), a free program, does the conversion, so you
need to install that too, and LaTeX if you want a PDF.

**An editor who works in Word.** Send them the Word document and let them use
tracked changes and comments. When it comes back, importing it now takes one
step: their changes appear in your scenes as [suggestions](/docs/review/), which
you accept or reject one by one.

![A scene with suggested changes and a comment, coloured in the editor, and the Review view listing them](/docs/images/review.webp)

The documentation is new as well: shorter pages, more screenshots, and an
introduction to [markdown](/docs/markdown/) if you have never used it. The
[changelog](/changelog/) lists everything else.

## If you already use Scribbler

Exports now always go into the project's `exports` folder. If a preset writes
somewhere else, Scribbler offers to change it the first time you run it. Files
you exported earlier stay where they are.

## Try it

Scribbler is free and open source, and runs on macOS, Windows and Linux. Install
it from the
[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=lars-derichter.scribbler)
or from [Open VSX](https://open-vsx.org/extension/lars-derichter/scribbler). If
you have never used VS Code, the [installation guide](/docs/installation/)
starts from there, and [Getting started](/docs/getting-started/) takes you to
your first scene. Already have a folder of markdown notes? You can
[import](/docs/import/) it in one step.

Found a bug, or missing something?
[Tell me on GitHub](https://github.com/lars-derichter/scribbler/issues).
