import assert from 'node:assert/strict';
import { test } from 'node:test';
import markdownIt from 'markdown-it';
import { REPO, docLinks, rewriteHref, splitTitle } from './docs.js';

test('splitTitle takes the leading H1 off the body', () => {
  assert.deepEqual(splitTitle('# Getting started\n\nText.\n'), {
    title: 'Getting started',
    body: '\nText.\n',
  });
});

test('splitTitle leaves a document without H1 whole', () => {
  assert.deepEqual(splitTitle('Text.\n# Later\n'), {
    title: undefined,
    body: 'Text.\n# Later\n',
  });
});

test('a published doc becomes its page, anchor kept', () => {
  assert.equal(rewriteHref('outliner.md', 'docs'), '/docs/outliner/');
  assert.equal(
    rewriteHref('./links.md#when-a-file-moves', 'docs'),
    '/docs/links/#when-a-file-moves',
  );
  assert.equal(
    rewriteHref('docs/review.md#marks-in-a-title', ''),
    '/docs/review/#marks-in-a-title',
  );
});

test('a doc that is not published points to GitHub', () => {
  assert.equal(
    rewriteHref('architecture.md', 'docs'),
    `${REPO}/blob/main/docs/architecture.md`,
  );
  assert.equal(
    rewriteHref('../README.md#install', 'docs'),
    `${REPO}/blob/main/README.md#install`,
  );
});

test('images in docs/images are served from the site', () => {
  assert.equal(rewriteHref('images/map.png', 'docs'), '/docs/images/map.png');
  assert.equal(
    rewriteHref('docs/images/hero.png', ''),
    '/docs/images/hero.png',
  );
});

test('absolute URLs, site paths, anchors and escapes are left alone', () => {
  for (const href of [
    'https://criticmarkup.com',
    'mailto:someone@example.com',
    '/blog/',
    '#start-from-existing-files',
    '../../outside.md',
    '',
  ]) {
    assert.equal(rewriteHref(href, 'docs'), href);
  }
});

test('the plugin rewrites only pages that set linkBase', () => {
  const md = markdownIt().use(docLinks);
  const src = '[Links](links.md) ![Map](images/map.png)';
  assert.match(
    md.render(src, { linkBase: 'docs' }),
    /href="\/docs\/links\/".*src="\/docs\/images\/map.png"/,
  );
  assert.match(md.render(src, {}), /href="links.md"/);
});
