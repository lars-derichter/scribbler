import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  isPrettierConfig,
  prettierAdvice,
  PROJECT_PRETTIERRC,
} from './prettierConfig';

function found(name: string, text: string) {
  return { path: `/home/anna/${name}`, name, text };
}

describe('prettierAdvice', () => {
  it('writes a config when Prettier finds none', () => {
    expect(prettierAdvice(undefined)).toEqual({ kind: 'write' });
  });

  it('accepts a config that rewraps prose without a width of its own', () => {
    expect(
      prettierAdvice(found('.prettierrc.json', '{ "proseWrap": "always" }')),
    ).toEqual({ kind: 'fine' });
    expect(
      prettierAdvice(found('.prettierrc', 'proseWrap: always\nsemi: false\n')),
    ).toEqual({ kind: 'fine' });
  });

  it('notes a config without proseWrap: always', () => {
    expect(
      prettierAdvice(found('.prettierrc.json', '{ "singleQuote": true }')),
    ).toEqual({ kind: 'noProseWrap', path: '/home/anna/.prettierrc.json' });
    expect(
      prettierAdvice(found('.prettierrc.yaml', 'proseWrap: preserve\n')),
    ).toEqual({ kind: 'noProseWrap', path: '/home/anna/.prettierrc.yaml' });
  });

  it('notes a config whose printWidth wins over .editorconfig', () => {
    expect(
      prettierAdvice(
        found('.prettierrc', '{ "proseWrap": "always", "printWidth": 100 }'),
      ),
    ).toEqual({
      kind: 'printWidth',
      path: '/home/anna/.prettierrc',
      width: 100,
    });
  });

  it('lays markdown overrides over the top level', () => {
    expect(
      prettierAdvice(
        found(
          '.prettierrc.json',
          JSON.stringify({
            printWidth: 100,
            overrides: [
              { files: '*.ts', options: { proseWrap: 'never' } },
              { files: ['*.md'], options: { proseWrap: 'always' } },
            ],
          }),
        ),
      ),
    ).toMatchObject({ kind: 'printWidth', width: 100 });
    expect(
      prettierAdvice(
        found(
          '.prettierrc.json',
          JSON.stringify({
            overrides: [
              { files: '*.{md,mdx}', options: { proseWrap: 'always' } },
            ],
          }),
        ),
      ),
    ).toEqual({ kind: 'fine' });
    expect(
      prettierAdvice(
        found(
          '.prettierrc.json',
          JSON.stringify({
            proseWrap: 'always',
            overrides: [{ files: 'docs/*.md', options: { printWidth: 60 } }],
          }),
        ),
      ),
    ).toMatchObject({ kind: 'printWidth', width: 60 });
  });

  it('reads the prettier key of package.json and package.yaml', () => {
    expect(
      prettierAdvice(
        found('package.json', '{ "prettier": { "proseWrap": "always" } }'),
      ),
    ).toEqual({ kind: 'fine' });
    expect(
      prettierAdvice(found('package.yaml', 'prettier:\n  semi: false\n')),
    ).toMatchObject({ kind: 'noProseWrap' });
  });

  it('gives up on configs it cannot read as data', () => {
    for (const config of [
      found('prettier.config.js', 'export default { proseWrap: "always" };'),
      found('.prettierrc.toml', 'proseWrap = "always"'),
      found('package.json', '{ "prettier": "@company/prettier-config" }'),
      found('.prettierrc.json', '{ broken'),
    ]) {
      expect(prettierAdvice(config)).toEqual({
        kind: 'unknown',
        path: config.path,
      });
    }
  });
});

describe('isPrettierConfig', () => {
  it('counts every config file name', () => {
    expect(isPrettierConfig('.prettierrc', '')).toBe(true);
    expect(isPrettierConfig('prettier.config.mjs', '')).toBe(true);
    expect(isPrettierConfig('.editorconfig', '')).toBe(false);
  });

  it('counts package.json only with a prettier key', () => {
    expect(isPrettierConfig('package.json', '{ "name": "book" }')).toBe(false);
    expect(isPrettierConfig('package.json', '{ "prettier": {} }')).toBe(true);
    expect(isPrettierConfig('package.json', '{ broken')).toBe(false);
  });
});

describe('PROJECT_PRETTIERRC', () => {
  it('sets only proseWrap', () => {
    expect(parse(PROJECT_PRETTIERRC)).toEqual({ proseWrap: 'always' });
    expect(prettierAdvice(found('.prettierrc', PROJECT_PRETTIERRC))).toEqual({
      kind: 'fine',
    });
  });
});
