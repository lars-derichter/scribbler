import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { isProseMarkdownlint, PROSE_MARKDOWNLINT } from './markdownlintConfig';

describe('PROSE_MARKDOWNLINT', () => {
  it('is valid JSON with comments that turns the prose rules off', () => {
    expect(parse(PROSE_MARKDOWNLINT)).toEqual({
      default: true,
      MD013: false,
      MD026: false,
      MD036: false,
      MD044: { names: [], code_blocks: false },
    });
  });

  it('is recognized only unchanged', () => {
    expect(isProseMarkdownlint(PROSE_MARKDOWNLINT)).toBe(true);
    expect(isProseMarkdownlint(PROSE_MARKDOWNLINT.replace(/\n/g, '\r\n'))).toBe(
      true,
    );
    expect(
      isProseMarkdownlint(PROSE_MARKDOWNLINT.replace('[]', '["GitHub"]')),
    ).toBe(false);
  });
});
