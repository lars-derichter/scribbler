import { describe, expect, it } from 'vitest';
import { setMarkdownLineLength } from './editorConfig';

describe('setMarkdownLineLength', () => {
  it('writes a new file with a comment and no root = true', () => {
    const text = setMarkdownLineLength(undefined, 76);
    expect(text).toMatch(/^# Prettier reads max_line_length as printWidth/);
    expect(text.endsWith('[*.md]\nmax_line_length = 76\n')).toBe(true);
    expect(text).not.toMatch(/^root\s*=/m);
    expect(setMarkdownLineLength('  \n', 76)).toBe(text);
  });

  it('changes the width in an existing [*.md] section', () => {
    expect(
      setMarkdownLineLength(
        '[*]\nindent_size = 2\n\n[*.md]\nmax_line_length = 80\n',
        72,
      ),
    ).toBe('[*]\nindent_size = 2\n\n[*.md]\nmax_line_length = 72\n');
  });

  it('keeps the key spelling, spacing and a trailing comment', () => {
    expect(
      setMarkdownLineLength('[*.md]\nMax_Line_Length=80 # wide\n', 60),
    ).toBe('[*.md]\nMax_Line_Length=60 # wide\n');
  });

  it('adds the key after the last property of the section', () => {
    expect(
      setMarkdownLineLength(
        '[*.md]\n# hard breaks\ntrim_trailing_whitespace = false\n\n[*.py]\nindent_size = 4\n',
        76,
      ),
    ).toBe(
      '[*.md]\n# hard breaks\ntrim_trailing_whitespace = false\nmax_line_length = 76\n\n[*.py]\nindent_size = 4\n',
    );
    expect(setMarkdownLineLength('[*.md]\n', 76)).toBe(
      '[*.md]\nmax_line_length = 76\n',
    );
  });

  it('appends a [*.md] section when there is none', () => {
    expect(
      setMarkdownLineLength('root = true\n\n[*]\ncharset = utf-8\n\n', 76),
    ).toBe(
      'root = true\n\n[*]\ncharset = utf-8\n\n[*.md]\nmax_line_length = 76\n',
    );
    expect(setMarkdownLineLength('[*.{md,txt}]\nindent_size = 2', 76)).toBe(
      '[*.{md,txt}]\nindent_size = 2\n\n[*.md]\nmax_line_length = 76\n',
    );
  });

  it('changes the last [*.md] section, which wins', () => {
    expect(
      setMarkdownLineLength(
        '[*.md]\nmax_line_length = 80\n[*.md]\nmax_line_length = 90\n',
        70,
      ),
    ).toBe('[*.md]\nmax_line_length = 80\n[*.md]\nmax_line_length = 70\n');
  });

  it('keeps CRLF line endings and a missing final newline', () => {
    expect(setMarkdownLineLength('[*.md]\r\nmax_line_length = 80', 76)).toBe(
      '[*.md]\r\nmax_line_length = 76',
    );
    expect(setMarkdownLineLength('[*]\r\ncharset = utf-8\r\n', 76)).toBe(
      '[*]\r\ncharset = utf-8\r\n\r\n[*.md]\r\nmax_line_length = 76\r\n',
    );
  });

  it('returns the text unchanged when the width is already set', () => {
    const text = '[*.md]\nmax_line_length = 76\n';
    expect(setMarkdownLineLength(text, 76)).toBe(text);
  });
});
