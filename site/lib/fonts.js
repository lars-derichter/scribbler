// Cuts the display and handwriting fonts down to the characters the site
// sets in them. Special Elite keeps ASCII and typographic punctuation (its
// glyphs are heavy: Latin-1 would add a quarter), and the build warns when a
// heading uses a character outside it. Reenie Beanie keeps only the letters
// of the elements with class "hand", read from the built pages. Courier Prime
// is left whole: it sets all running text, and a subset saves little.
import fs from 'node:fs/promises';
import path from 'node:path';
import subsetFont from 'subset-font';

const range = (from, to) =>
  String.fromCodePoint(
    ...Array.from({ length: to - from + 1 }, (_, i) => from + i),
  );

// Printable ASCII and the typographic punctuation a title may use.
export const DISPLAY_TEXT = range(0x20, 0x7e) + ' –‘’“”…';

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (entity, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? entity;
    const hex = name[1].toLowerCase() === 'x';
    return String.fromCodePoint(
      parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10),
    );
  });

const textOf = (html, pattern) =>
  [...html.matchAll(pattern)]
    .map((match) => decode(match[2].replace(/<[^>]*>/g, '')))
    .join('');

// The text of every element whose class list includes "hand".
export const handText = (html) =>
  textOf(
    html,
    /<([a-z][a-z0-9]*)\b[^>]*\bclass="(?:[^"]*\s)?hand(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/\1>/gi,
  );

// The characters of the h1 and h2 headings, set in the display font, that
// the display subset lacks.
export const missingDisplayChars = (html) =>
  [...new Set(textOf(html, /<(h[12])\b[^>]*>([\s\S]*?)<\/\1>/gi))].filter(
    (ch) => !DISPLAY_TEXT.includes(ch) && !/\s/.test(ch),
  );

// Writes the two subsets into `outDir` from the fontsource packages in
// `modulesDir`, given the HTML of every built page.
export async function writeFontSubsets({ modulesDir, outDir, pages }) {
  const hand = [...new Set(pages.map(handText).join(''))].join('');
  const missing = [...new Set(pages.flatMap(missingDisplayChars))];
  if (missing.length) {
    console.warn(
      `[fonts] Headings use characters outside the Special Elite subset: ${missing.join(' ')}. Add them to DISPLAY_TEXT in site/lib/fonts.js.`,
    );
  }
  const fonts = [
    ['special-elite', 'special-elite-latin-400-normal.woff2', DISPLAY_TEXT],
    ['reenie-beanie', 'reenie-beanie-latin-400-normal.woff2', hand],
  ];
  await fs.mkdir(outDir, { recursive: true });
  await Promise.all(
    fonts.map(async ([pkg, file, text]) => {
      const source = path.join(modulesDir, '@fontsource', pkg, 'files', file);
      const subset = await subsetFont(await fs.readFile(source), text, {
        targetFormat: 'woff2',
      });
      await fs.writeFile(path.join(outDir, file), subset);
    }),
  );
}
