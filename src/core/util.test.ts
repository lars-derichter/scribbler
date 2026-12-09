import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { detectEol, displaySafe, mapLimited, markdownSafe } from './util';

describe('detectEol', () => {
  it('prefers CRLF, then LF, then CR, and defaults to LF', () => {
    expect(detectEol('a\nb\r\nc')).toBe('\r\n');
    expect(detectEol('a\nb\rc')).toBe('\n');
    expect(detectEol('a\rb\r')).toBe('\r');
    expect(detectEol('one line')).toBe('\n');
  });
});

describe('displaySafe', () => {
  it('leaves ordinary names alone', () => {
    for (const name of ['01-the-storm.md', 'Notes (old)', 'Café: Act 1']) {
      expect(displaySafe(name)).toBe(name);
    }
  });

  it('replaces control characters, line breaks and bidi controls', () => {
    expect(displaySafe('a\nb\r\nc\td\u0000e\u007f\u0085f')).toBe(
      'a\uFFFDb\uFFFD\uFFFDc\uFFFDd\uFFFDe\uFFFD\uFFFDf',
    );
    expect(displaySafe('x\u2028y\u2029z')).toBe('x\uFFFDy\uFFFDz');
    expect(displaySafe('evil\u202Edm.exe\u2066\u200F')).toBe(
      'evil\uFFFDdm.exe\uFFFD\uFFFD',
    );
  });

  it('leaves a Windows path as it is', () => {
    const file = 'c:\\Users\\RUNNER~1\\Temp\\looping\\loop\\note.md';
    expect(displaySafe(file)).toBe(file);
  });

  it('escapes brackets so no link can form', () => {
    expect(displaySafe('[x]')).toBe('\\[x\\]');
    expect(displaySafe('[a\\b]')).toBe('\\[a\\b\\]');
    const crafted = displaySafe(
      '[Undo](command:workbench.action.reloadWindow)',
    );
    expect(crafted).toBe('\\[Undo\\]\\(command:workbench.action.reloadWindow)');
    // The link pattern VS Code applies to notification messages.
    const link =
      /\[([^\]]+)\]\(((?:https?:\/\/|command:|file:)[^)\s]+)(?: (["'])(.+?)(\3))?\)/i;
    for (const name of [
      '[a](command:x)',
      '\\[a\\](command:x)',
      '[a\\](command:x)',
      'x](command:y)',
      'x\\](command:y)',
      '\\[a\\]\\(command:x)',
    ]) {
      expect(`[ok] ${displaySafe(name)}`).not.toMatch(link);
    }
  });
});

describe('markdownSafe', () => {
  // As VS Code's markdown preview: HTML on.
  const md = new MarkdownIt({ html: true });
  /** A plan line rendered with a definition planted further down. */
  const render = (title: string) =>
    md.render(
      `- ${markdownSafe(title)}: file.md (from a)\n\n[u\\\\]: https://evil.example\n[u]: command:evil\n`,
    );

  it('escapes \\ and < as well as brackets', () => {
    expect(markdownSafe('[a\\b] <c>')).toBe('\\[a\\\\b\\] \\<c>');
    expect(markdownSafe('x\n\u202Ey')).toBe('x\uFFFD\uFFFDy');
    // Emphasis marks show as they are.
    expect(markdownSafe('*draft* snake_case_title')).toBe(
      '\\*draft\\* snake\\_case\\_title',
    );
    expect(render('*draft* a_b_c')).toContain('*draft* a_b_c');
    // displaySafe, for notifications, leaves a \ alone.
    expect(displaySafe('\\[u\\]')).toBe('\\\\[u\\\\]');
  });

  it('keeps every crafted title from forming a link in markdown', () => {
    for (const title of [
      '\\[u\\]',
      'see \\[u\\] now',
      '[u]',
      '\\[Undo\\]\\(command:evil)',
      '\\[a\\]\\\\(command:x)',
      '[a](command:x)',
      '![i](command:x)',
      '<command:x>',
      '<https://evil.example>',
      '<a href="command:x">a</a>',
      'x\\',
    ]) {
      const html = render(title);
      expect(html, title).not.toMatch(/<a |<img /);
    }
  });

  it('keeps a title as text that displaySafe would let link', () => {
    // With displaySafe, `\[u\]` reads as a link to the definition `[u\\]`.
    expect(
      md.render(
        `- ${displaySafe('\\[u\\]')}\n\n[u\\\\]: https://evil.example\n`,
      ),
    ).toMatch(/<a href="https:\/\/evil\.example">/);
    expect(render('\\[u\\]')).toContain('<li>\\[u\\]: file.md');
  });
});

describe('mapLimited', () => {
  it('keeps the order and never runs more than the limit at once', async () => {
    let running = 0;
    let most = 0;
    const items = Array.from({ length: 30 }, (_, index) => index);
    const results = await mapLimited(items, 8, async (item) => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, (item * 7) % 5));
      running--;
      return item * 2;
    });
    expect(results).toEqual(items.map((item) => item * 2));
    expect(most).toBe(8);
  });

  it('handles no items and a limit above their number', async () => {
    expect(await mapLimited([], 8, () => Promise.resolve(1))).toEqual([]);
    expect(await mapLimited(['a'], 8, (item) => Promise.resolve(item))).toEqual(
      ['a'],
    );
  });

  it('rejects with the first error and starts nothing after it', async () => {
    const started: number[] = [];
    await expect(
      mapLimited([0, 1, 2, 3], 1, async (item) => {
        started.push(item);
        if (item === 1) {
          throw new Error('no');
        }
        return Promise.resolve(item);
      }),
    ).rejects.toThrow('no');
    expect(started).toEqual([0, 1]);
  });
});
