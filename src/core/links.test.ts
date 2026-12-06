import { describe, expect, it } from 'vitest';
import {
  isRelativeDestination,
  normalizePath,
  rebaseLinks,
  relativeDestinations,
  relativePath,
} from './links';

const up = (path: string) => `../draft/${path}`;

describe('isRelativeDestination', () => {
  it('is true only for paths relative to the file', () => {
    for (const dest of ['img/a.png', 'a.md#top', '../x.png', 'a%20b.png']) {
      expect(isRelativeDestination(dest)).toBe(true);
    }
    for (const dest of [
      '',
      '#top',
      '/abs.png',
      '//host/x',
      'https://x.org',
      'mailto:a@b.c',
      'C:/x.png',
      '?q',
    ]) {
      expect(isRelativeDestination(dest)).toBe(false);
    }
  });
});

describe('paths', () => {
  it('normalizes and relates absolute paths', () => {
    expect(normalizePath('/p/./draft/../img//a.png')).toBe('/p/img/a.png');
    expect(normalizePath('/../a')).toBe('/a');
    expect(normalizePath('a/../../b')).toBe('../b');
    expect(relativePath('/p/build', '/p/draft/img/a.png')).toBe(
      '../draft/img/a.png',
    );
    expect(relativePath('/p', '/p/draft/a.png')).toBe('draft/a.png');
    expect(relativePath('/p/draft', '/p/draft')).toBe('.');
  });
});

describe('relativeDestinations', () => {
  it('lists relative links, images and references once, not code', () => {
    const body = [
      '![Map](img/map.png) [a](a.md#x) [again](a.md#x) [web](https://x.org)',
      '[top](#top) `[code](code.md)` [ref][r]',
      '',
      '    [indented](block.md)',
      '',
      '[r]: notes.md',
      '[unused]: <other file.md>',
      '',
    ].join('\n');
    expect(relativeDestinations(body)).toEqual([
      'img/map.png',
      'a.md#x',
      'notes.md',
      'other%20file.md',
    ]);
  });
});

describe('rebaseLinks', () => {
  it('rewrites inline links and images, keeping query and fragment', () => {
    expect(
      rebaseLinks(
        'See ![A dot](img/dot.png "Title") and [notes](notes.md#part?x).\n',
        up,
      ),
    ).toEqual({
      text: 'See ![A dot](../draft/img/dot.png "Title") and [notes](../draft/notes.md#part?x).\n',
      unlocated: [],
    });
  });

  it('leaves URLs, anchors, absolute paths and code alone', () => {
    const body = [
      '[web](https://example.org) [top](#top) [abs](/x.png) [mail](mailto:a@b.c)',
      '',
      '`[code](img/a.png)`',
      '',
      '```',
      '![fence](img/a.png)',
      '```',
      '',
      '    ![indented](img/a.png)',
      '',
    ].join('\n');
    expect(rebaseLinks(body, up)).toEqual({ text: body, unlocated: [] });
  });

  it('rewrites angle brackets, parentheses and reference definitions', () => {
    const body =
      '![a](<my pic.png>) [b](a_(1).md) [c][ref] ![d][img]\n\n[ref]: chapter.md\n  [img]: <img/d d.png> "T"\n';
    expect(rebaseLinks(body, up).text).toBe(
      '![a](<../draft/my pic.png>) [b](../draft/a_(1).md) [c][ref] ![d][img]\n\n[ref]: ../draft/chapter.md\n  [img]: <../draft/img/d d.png> "T"\n',
    );
  });

  it('rewrites links in headings, quotes and lists', () => {
    expect(
      rebaseLinks('# [T](t.md)\n\n> ![q](q.png)\n\n- [l](l.md)\n', up).text,
    ).toBe(
      '# [T](../draft/t.md)\n\n> ![q](../draft/q.png)\n\n- [l](../draft/l.md)\n',
    );
  });

  it('leaves a destination it cannot tell apart, and says so', () => {
    const body = 'A [link](a.md) and `see ](a.md)` here.\n';
    expect(rebaseLinks(body, up)).toEqual({
      text: body,
      unlocated: ['a.md'],
    });
    const split = '[link](\na.md)\n';
    expect(rebaseLinks(split, up)).toEqual({
      text: split,
      unlocated: ['a.md'],
    });
    const table = '| a |\n| - |\n| ![x](x.png) |\n';
    expect(rebaseLinks(table, up).unlocated).toEqual(['x.png']);
    const quoted = '[x][r]\n\n> [r]: r.md\n';
    expect(rebaseLinks(quoted, up)).toEqual({
      text: quoted,
      unlocated: ['r.md'],
    });
  });
});
