import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/core/**/*.test.ts', 'scripts/**/*.test.mjs'],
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
