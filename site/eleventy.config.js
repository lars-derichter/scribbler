import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { slug } from 'github-slugger';
import markdownItAnchor from 'markdown-it-anchor';
import { DOCS, docLinks, splitTitle } from './lib/docs.js';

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
  // source changes, so `npm run serve` shows edits to the docs.
  eleventyConfig.addWatchTarget('../docs/*.md', { resetConfig: true });
  eleventyConfig.addWatchTarget('../CHANGELOG.md', { resetConfig: true });

  eleventyConfig.addPassthroughCopy({
    '../docs/images/*.{png,jpg,jpeg,gif,webp,svg}': 'docs/images',
    '../media/icon.png': 'assets/icon.png',
    'src/assets': 'assets',
    // Fonts, self-hosted from their npm packages, with their licences.
    'node_modules/@fontsource/special-elite/files/special-elite-latin-400-normal.woff2':
      'assets/fonts/special-elite-latin-400-normal.woff2',
    'node_modules/@fontsource/courier-prime/files/courier-prime-latin-[47]00-*.woff2':
      'assets/fonts',
    'node_modules/@fontsource/special-elite/LICENSE':
      'assets/fonts/LICENSE-special-elite.txt',
    'node_modules/@fontsource/courier-prime/LICENSE':
      'assets/fonts/LICENSE-courier-prime.txt',
  });

  return {
    dir: {
      input: 'src',
      includes: '_includes',
      layouts: '_includes/layouts',
      data: '_data',
      output: '_site',
    },
    htmlTemplateEngine: 'njk',
    markdownTemplateEngine: 'njk',
  };
}
