// The user docs the site publishes, and the link rewriting that lets them stay
// plain markdown in docs/, readable on GitHub as they are.
import path from 'node:path';

export const REPO = 'https://github.com/lars-derichter/scribbler';

// Navigation order. Everything else in docs/ (architecture, plan, backlog,
// agents/, proces/) is for developers and stays off the site.
export const DOCS = [
  { slug: 'installation', nav: 'Installation' },
  { slug: 'getting-started', nav: 'Getting started' },
  { slug: 'writing-setup', nav: 'Setting up for writing' },
  { slug: 'markdown', nav: 'Markdown basics' },
  { slug: 'outliner', nav: 'The outliner' },
  { slug: 'metadata', nav: 'Metadata' },
  { slug: 'scroll', nav: 'The Scroll' },
  { slug: 'split-and-merge', nav: 'Split and merge' },
  { slug: 'links', nav: 'Links' },
  { slug: 'review', nav: 'Revising and commenting' },
  { slug: 'import', nav: 'Import' },
  { slug: 'export-and-pandoc', nav: 'Export and pandoc' },
  { slug: 'git-save-points', nav: 'Save points' },
  { slug: 'keyboard-shortcuts', nav: 'Keyboard shortcuts' },
  { slug: 'manifest-reference', nav: 'Project file reference' },
  { slug: 'technical-details', nav: 'Technical details' },
];

const SLUGS = new Set(DOCS.map((d) => d.slug));

// Splits a document's leading `# Title` line from the rest, so the layout can
// set the title itself.
export function splitTitle(markdown) {
  const match = /^\s*# (.+?)[ \t]*\r?\n/.exec(markdown);
  if (!match) return { title: undefined, body: markdown };
  return { title: match[1], body: markdown.slice(match[0].length) };
}

// Maps a link or image path written relative to `base` (a folder relative to
// the repository root: 'docs' for the docs, '' for CHANGELOG.md) to where it
// lives on the site. A published doc becomes its page, a file in docs/images/
// is served as is, anything else points to GitHub. Absolute URLs, site paths
// and in-page anchors are left alone.
export function rewriteHref(href, base) {
  if (!href || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(href)) return href;
  const [, file, hash = ''] = /^([^?#]*)(.*)$/.exec(href);
  const resolved = path.posix.normalize(path.posix.join(base, file));
  if (resolved.startsWith('../')) return href;

  const doc = /^docs\/([^/]+)\.md$/.exec(resolved);
  if (doc && SLUGS.has(doc[1])) return `/docs/${doc[1]}/${hash}`;
  if (resolved.startsWith('docs/images/')) return `/${resolved}${hash}`;
  return `${REPO}/blob/main/${resolved}${hash}`;
}

// A markdown-it plugin: rewrites link hrefs and image srcs of pages whose data
// sets `linkBase`. Other pages (the home page, blog posts) are untouched.
export function docLinks(md) {
  md.core.ruler.push('doc_links', (state) => {
    const base = state.env?.linkBase;
    if (base === undefined) return;
    const visit = (tokens) => {
      for (const token of tokens) {
        if (token.type === 'link_open') {
          token.attrSet('href', rewriteHref(token.attrGet('href'), base));
        } else if (token.type === 'image') {
          token.attrSet('src', rewriteHref(token.attrGet('src'), base));
        }
        if (token.children) visit(token.children);
      }
    };
    visit(state.tokens);
  });
}
