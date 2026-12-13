// Bundles the extension into dist/extension.js and the Inspector webview
// into dist/webview/, and copies the webview's assets (its stylesheet, and
// the codicon font from @vscode/codicons with its licence) next to it.
//   node esbuild.mjs               development build (sourcemaps)
//   node esbuild.mjs --production  minified, no sourcemaps (used for the VSIX)
//   node esbuild.mjs --watch       rebuild on change (used by the watch task)
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import * as esbuild from 'esbuild';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/**
 * Logs build start and end in the format the problem matcher in
 * .vscode/tasks.json expects, so F5 waits for the first build.
 * @type {import('esbuild').Plugin}
 */
const watchLogger = {
  name: 'watch-logger',
  setup(build) {
    build.onStart(() => {
      console.log('[watch] build started');
    });
    build.onEnd((result) => {
      for (const { text, location } of result.errors) {
        console.error(`✘ [ERROR] ${text}`);
        if (location) {
          console.error(
            `    ${location.file}:${location.line}:${location.column}:`,
          );
        }
      }
      console.log('[watch] build finished');
    });
  },
};

// Start clean so a production build never ships a stale sourcemap.
rmSync('dist', { recursive: true, force: true });

/**
 * Copies the webview stylesheet and the codicons into dist/. The codicons
 * are CC-BY-4.0: their licence ships with them.
 */
function copyAssets() {
  mkdirSync('dist/webview', { recursive: true });
  cpSync('src/webview/inspector.css', 'dist/webview/inspector.css');
  const codicons = 'node_modules/@vscode/codicons';
  mkdirSync('dist/codicons', { recursive: true });
  for (const file of ['dist/codicon.css', 'dist/codicon.ttf', 'LICENSE']) {
    const source = `${codicons}/${file}`;
    if (!existsSync(source)) {
      throw new Error(`${source} is missing; run npm ci`);
    }
    cpSync(source, `dist/codicons/${file.replace(/^dist\//, '')}`);
  }
}

/** @type {import('esbuild').Plugin} */
const assets = {
  name: 'assets',
  setup(build) {
    build.onEnd(() => copyAssets());
  },
};

const webview = await esbuild.context({
  entryPoints: ['src/webview/inspector.ts'],
  outfile: 'dist/webview/inspector.js',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: production,
  sourcemap: !production,
  sourcesContent: false,
  logLevel: watch ? 'silent' : 'warning',
  plugins: [assets],
});

const ctx = await esbuild.context({
  entryPoints: ['src/extension/extension.ts'],
  outfile: 'dist/extension.js',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node22',
  external: ['vscode'],
  // jsonc-parser's main build is UMD, which loads its parts with a require
  // esbuild can't follow; its ES module build bundles.
  alias: { 'jsonc-parser': './node_modules/jsonc-parser/lib/esm/main.js' },
  minify: production,
  sourcemap: !production,
  sourcesContent: false,
  logLevel: watch ? 'silent' : 'warning',
  plugins: watch ? [watchLogger] : [],
});

if (watch) {
  await Promise.all([ctx.watch(), webview.watch()]);
} else {
  const results = await Promise.all([ctx.rebuild(), webview.rebuild()]);
  await Promise.all([ctx.dispose(), webview.dispose()]);
  if (results.some((result) => result.errors.length > 0)) {
    process.exit(1);
  }
}
