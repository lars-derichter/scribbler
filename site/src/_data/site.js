import fs from 'node:fs';
import { DOCS, REPO } from '../../lib/docs.js';

const pkg = JSON.parse(
  fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
);

export default {
  title: 'Scribbler.md',
  url: 'https://scribbler.md',
  description:
    'Scribbler is a VS Code extension for writing a book in plain markdown files: an outline of your scenes, split and merge, and one manuscript for pandoc.',
  version: pkg.version,
  repo: REPO,
  marketplace: `https://marketplace.visualstudio.com/items?itemName=${pkg.publisher}.${pkg.name}`,
  openVsx: `https://open-vsx.org/extension/${pkg.publisher}/${pkg.name}`,
  releases: `${REPO}/releases/latest`,
  coffee: 'https://buymeacoffee.com/larsderichter',
  docs: DOCS,
};
