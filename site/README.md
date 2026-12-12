# scribbler.md

The companion site, built with [Eleventy](https://www.11ty.dev) and deployed to
GitHub Pages by `.github/workflows/pages.yml`.

```sh
npm ci
npm run serve   # http://localhost:8080, rebuilds on save
npm run build   # into _site/
npm test        # unit tests of lib/
npm run check   # after a build: every internal link and anchor resolves
```

Build and serve through these scripts, not with `npx eleventy` in this folder:
they run Eleventy from the repository root, because the site reads `../docs/`,
`../media/` and `../CHANGELOG.md` and Eleventy's watch mode writes stale pages
when it watches files outside its working directory.

## The docs

The pages under `/docs/` are the files in `../docs/`, rendered as they are. The
list of published docs and their order is `DOCS` in `lib/docs.js`; a new user
doc goes there. Links between docs (`links.md#when-a-file-moves`) are rewritten
to site pages, so write them as you would for GitHub.

## Writing a blog post

Add a markdown file to `src/blog/posts/`. Its file name is its URL:
`plain-markdown.md` becomes `/blog/plain-markdown/`.

```markdown
---
title: Why plain markdown
description: One sentence for the blog index, the feed and link previews.
date: 2026-12-15
draft: true
---

The text of the post.
```

- `draft: true` shows the post in `npm run serve`, marked as a draft, and keeps
  it out of the build. Remove the line to publish.
- Link to the docs with site paths: `[the outliner](/docs/outliner/)`.
- Put images in `src/blog/img/` and refer to them by site path:
  `![The outline](/blog/img/outline.png)`.

The Blog link in the navigation and the feed link appear once the first post is
published. The feed is at `/feed.xml`.
