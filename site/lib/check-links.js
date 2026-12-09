// Checks the built site: every internal link, image and stylesheet url() must
// resolve to a file, and every #anchor to an id on its page. Exits 1 and lists what is broken.
// Usage: node lib/check-links.js <output folder>
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? '_site');

function filesOf(dir, ext) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesOf(full, ext);
    return entry.name.endsWith(ext) ? [full] : [];
  });
}

// The file a site path is served from, or undefined.
function target(urlPath) {
  const file = path.join(root, decodeURIComponent(urlPath));
  for (const candidate of [file, path.join(file, 'index.html')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return undefined;
}

const ids = new Map();
function idsOf(file) {
  if (!ids.has(file)) {
    const html = fs.readFileSync(file, 'utf8');
    ids.set(
      file,
      new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])),
    );
  }
  return ids.get(file);
}

const broken = [];
const files = filesOf(root, '.html');
for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');
  for (const [, ref] of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
    if (!ref.startsWith('/') && !ref.startsWith('#')) continue;
    if (ref.startsWith('//')) continue;
    const [, urlPath, hash] = /^([^#?]*)(?:\?[^#]*)?(?:#(.*))?$/.exec(ref);
    const dest = urlPath ? target(urlPath) : file;
    const where = path.relative(root, file);
    if (!dest) broken.push(`${where}: ${ref} (no such file)`);
    else if (
      hash &&
      dest.endsWith('.html') &&
      !idsOf(dest).has(decodeURIComponent(hash))
    ) {
      broken.push(`${where}: ${ref} (no such anchor)`);
    }
  }
}

for (const file of filesOf(root, '.css')) {
  const css = fs.readFileSync(file, 'utf8');
  for (const [, ref] of css.matchAll(/url\(['"]?(\/[^'")]+)['"]?\)/g)) {
    if (!target(ref)) {
      broken.push(`${path.relative(root, file)}: ${ref} (no such file)`);
    }
  }
}

if (broken.length) {
  console.error(`${broken.length} broken link(s):\n${broken.join('\n')}`);
  process.exit(1);
}
console.log(`Checked ${files.length} pages: all internal links resolve.`);
