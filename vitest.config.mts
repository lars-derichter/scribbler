import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The webview tests run the Inspector's browser code in happy-dom; each
    // of them says so in a `@vitest-environment happy-dom` comment.
    include: [
      'src/core/**/*.test.ts',
      'src/webview/**/*.test.ts',
      'scripts/**/*.test.mjs',
    ],
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts'],
      exclude: [
        'src/core/**/*.test.ts',
        'src/core/__fixtures__/**',
        'src/core/**/testkit.ts',
      ],
      reporter: ['text', 'html', 'lcov'],
      thresholds: { lines: 90 },
    },
  },
});
