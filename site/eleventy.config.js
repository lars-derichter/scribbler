import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { feedPlugin } from '@11ty/eleventy-plugin-rss';
import { slug } from 'github-slugger';
import markdownItAnchor from 'markdown-it-anchor';
import { DOCS, docLinks, splitTitle } from './lib/docs.js';
import { writeFontSubsets } from './lib/fonts.js';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const read = (file) => fs.readFileSync(path.join(repoRoot, file), 'utf8');

// The first plain paragraph of a doc, for the docs index.
function firstParagraph(body) {
  return body
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.trim())
    .find((block) => block && !/^(#|\||-|\d+\.|<|```|>)/.test(block))
    ?.replace(/\s*\r?\n\s*/g, ' ');
}

// Eleventy runs from the repository root (see the scripts in package.json), so
// every path below is relative to it. The site uses docs/, media/ and
// CHANGELOG.md from outside site/, and Eleventy 3.1 mishandles watched paths
// outside its working directory: it moves the watcher up a level and never
// maps the changed paths back, so `npm run serve` keeps writing stale pages.
export default function (eleventyConfig) {
  let markdown;
  eleventyConfig.amendLibrary('md', (md) => {
    // GitHub's heading ids, so links like links.md#when-a-file-moves that
    // work on GitHub work here too.
    md.use(markdownItAnchor, { slugify: (s) => slug(s), tabIndex: false });
    md.use(docLinks);
    markdown = md;
  });
  eleventyConfig.addFilter('mdInline', (text, linkBase) =>
    markdown.renderInline(text ?? '', { linkBase }),
  );

  // The docs stay in docs/ as plain markdown: each one becomes a virtual
  // template, rendered as markdown only (no template language, so CriticMarkup
  // and braces in examples come through as written).
  DOCS.forEach(({ slug: name }, index) => {
    const { title, body } = splitTitle(read(`docs/${name}.md`));
    eleventyConfig.addTemplate(`docs/${name}.md`, body, {
      title,
      name,
      index,
      pageNumber: index + 2,
      summary: firstParagraph(body),
      layout: 'doc.njk',
      permalink: `/docs/${name}/`,
      linkBase: 'docs',
      templateEngineOverride: 'md',
    });
  });

  eleventyConfig.addCollection('docs', (api) =>
    api
      .getAll()
      .filter((item) => item.data.layout === 'doc.njk')
      .sort((a, b) => a.data.index - b.data.index),
  );

  // Blog posts: src/blog/posts/*.md. A post with `draft: true` shows in
  // `npm run serve` but is left out of the build.
  eleventyConfig.addPreprocessor('drafts', '*', (data) => {
    if (data.draft && process.env.ELEVENTY_RUN_MODE === 'build') return false;
  });
  const dateFormat = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  eleventyConfig.addFilter('readableDate', (date) => dateFormat.format(date));
  eleventyConfig.addFilter('isoDate', (date) =>
    date.toISOString().slice(0, 10),
  );
  eleventyConfig.addPlugin(feedPlugin, {
    type: 'atom',
    outputPath: '/feed.xml',
    collection: { name: 'post', limit: 20 },
    metadata: {
      language: 'en',
      title: 'Scribbler.md',
      subtitle: 'Writing a book in plain markdown, in VS Code.',
      base: 'https://scribbler.md/',
      author: { name: 'Lars De Richter' },
    },
  });

  const changelog = splitTitle(read('CHANGELOG.md'));
  eleventyConfig.addTemplate('changelog.md', changelog.body, {
    title: changelog.title,
    description: 'What changed in each Scribbler release.',
    layout: 'page.njk',
    permalink: '/changelog/',
    linkBase: '',
    templateEngineOverride: 'md',
  });

  // The virtual templates are read when the config runs: reload it when a
  // source changes, so `npm run serve` shows edits to the docs and changelog.
  eleventyConfig.addWatchTarget('docs/*.md', { resetConfig: true });
  eleventyConfig.addWatchTarget('CHANGELOG.md', { resetConfig: true });

  eleventyConfig.addPassthroughCopy({
    'docs/images/*.{png,jpg,jpeg,gif,webp,svg}': 'docs/images',
    'media/icon.png': 'assets/icon.png',
    'site/src/assets': 'assets',
    'site/src/blog/img': 'blog/img',
    // Fonts, self-hosted from their npm packages, with their licences. Special
    // Elite and Reenie Beanie are subset after the build, below.
    'site/node_modules/@fontsource/courier-prime/files/courier-prime-latin-[47]00-*.woff2':
      'assets/fonts',
    'site/node_modules/@fontsource/reenie-beanie/LICENSE':
      'assets/fonts/LICENSE-reenie-beanie.txt',
    'site/node_modules/@fontsource/special-elite/LICENSE':
      'assets/fonts/LICENSE-special-elite.txt',
    'site/node_modules/@fontsource/courier-prime/LICENSE':
      'assets/fonts/LICENSE-courier-prime.txt',
  });

  // The display and handwriting fonts, cut down to what the pages use. The
  // handwriting is read from the built pages, so it follows the text.
  eleventyConfig.on('eleventy.after', ({ results }) =>
    writeFontSubsets({
      modulesDir: path.join(repoRoot, 'site/node_modules'),
      outDir: path.join(repoRoot, 'site/_site/assets/fonts'),
      pages: results
        .filter((r) => r.outputPath?.endsWith('.html'))
        .map((r) => r.content),
    }),
  );

  return {
    dir: {
      input: 'site/src',
      includes: '_includes',
      layouts: '_includes/layouts',
      data: '_data',
      output: 'site/_site',
    },
    htmlTemplateEngine: 'njk',
    markdownTemplateEngine: 'njk',
  };
}
