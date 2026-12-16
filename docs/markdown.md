# Markdown basics

A scribble is a plain text file in markdown: ordinary text with a few characters
for headings, emphasis and the like. This page has all you need to start. If you
already know markdown, skip it.

To see the result while you write, press Cmd+K V (Ctrl+K V on Windows and
Linux): the preview opens beside your text.

## Paragraphs

Leave an empty line between two paragraphs. A single line break doesn't start a
new one, so the lines below are one paragraph:

```markdown
Rain hit the deck.
Anna held on to the rail.

Nobody had seen the light go out.
```

## Emphasis and headings

| You type         | You get              |
| ---------------- | -------------------- |
| `*italic*`       | _italic_             |
| `**bold**`       | **bold**             |
| `~~struck out~~` | ~~struck out~~       |
| `# The Storm`    | a heading            |
| `## The harbour` | a heading below that |

A scribble starts with a `#` heading: its title. Use `##` and `###` for headings
inside it. Put an empty line above and below a heading.

## Scene breaks

Three asterisks on a line of their own make a break:

```markdown
The door closed.

***

By morning the sea was calm.
```

## Lists and quotes

```markdown
- bread
- lamp oil

1. Row to the island.
2. Find the keeper.

> The lamp has never gone out. Not in forty years.
```

Put an empty line above a list. Without it, an export to Word or PDF reads the
list as part of the paragraph.

## Links, images and footnotes

```markdown
See [the weather report](https://example.com) and [[The Storm]].

![A map of the island](images/map.png)

The lamp was lit in 1861.[^lamp]

[^lamp]: According to the keeper's log.
```

`[[The Storm]]` links to another scribble by its title: see [Links](links.md).

Give every footnote in the project a name of its own, such as `[^lamp]`. When
two scribbles in one export both have a `[^1]`, one of the two notes is lost.

## When a character disappears

If you want to write a `*`, `_`, `#` or `[` that markdown would read as markup,
put a backslash in front of it: `\*`.

## Learn more

GitHub's guide to
[basic writing and formatting](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax)
explains all of this and more, such as tables and task lists, which work in
Scribbler too. What belongs to GitHub itself, such as alerts, mentions and emoji
codes, doesn't work in an export, and a web address becomes a link only when you
write it as one.
