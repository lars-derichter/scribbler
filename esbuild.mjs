// Bundles the extension into dist/extension.js.
//   node esbuild.mjs               development build (sourcemaps)
//   node esbuild.mjs --production  minified, no sourcemaps (used for the VSIX)
//   node esbuild.mjs --watch       rebuild on change (used by the watch task)
import { rmSync } from 'node:fs';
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

const ctx = await esbuild.context({
  entryPoints: ['src/extension/extension.ts'],
  outfile: 'dist/extension.js',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node22',
  external: ['vscode'],
  minify: production,
  sourcemap: !production,
  sourcesContent: false,
  logLevel: watch ? 'silent' : 'warning',
  plugins: watch ? [watchLogger] : [],
});

if (watch) {
  await ctx.watch();
} else {
  const result = await ctx.rebuild();
  await ctx.dispose();
  if (result.errors.length > 0) {
    process.exit(1);
  }
}
