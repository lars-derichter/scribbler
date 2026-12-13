import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DISPLAY_TEXT,
  handText,
  missingDisplayChars,
  writeFontSubsets,
} from './fonts.js';

test('handText collects the text of elements with class hand', () => {
  const html =
    '<h2>Buy me a <del>coffee</del> <ins class="hand">tea</ins></h2>' +
    '<p class="note hand big">ginger <b>&amp;</b> lemon</p><span class="handy">no</span>';
  assert.equal(handText(html), 'teaginger & lemon');
});

test('DISPLAY_TEXT covers ASCII and curly quotes', () => {
  for (const ch of 'Az09?[] ’…') assert.ok(DISPLAY_TEXT.includes(ch), ch);
});

test('missingDisplayChars names heading characters outside the subset', () => {
  const html = '<h1 id="x">Caf&eacute; Café</h1><h2>Plain’s</h2><h3>Ünder</h3>';
  assert.deepEqual(missingDisplayChars(html), ['é']);
});

test('writeFontSubsets writes two smaller woff2 files', async () => {
  const modulesDir = fileURLToPath(new URL('../node_modules', import.meta.url));
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fonts-'));
  await writeFontSubsets({
    modulesDir,
    outDir,
    pages: ['<ins class="hand">tea</ins>'],
  });
  for (const [pkg, file] of [
    ['special-elite', 'special-elite-latin-400-normal.woff2'],
    ['reenie-beanie', 'reenie-beanie-latin-400-normal.woff2'],
  ]) {
    const subset = await fs.readFile(path.join(outDir, file));
    const full = await fs.stat(
      path.join(modulesDir, '@fontsource', pkg, 'files', file),
    );
    assert.equal(subset.subarray(0, 4).toString(), 'wOF2');
    assert.ok(subset.length < full.size, `${file} is smaller`);
  }
  await fs.rm(outDir, { recursive: true });
});
