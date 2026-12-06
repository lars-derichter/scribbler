import { describe, expect, it, vi } from 'vitest';
import {
  FileNameSet,
  freeFileName,
  MAX_SLUG_LENGTH,
  slugify,
  uniqueFileName,
} from './slug';

describe('slugify', () => {
  it.each([
    ['The Storm', 'the-storm'],
    ['  Chapter 1: The Storm!  ', 'chapter-1-the-storm'],
    ['Één café, één crème brûlée', 'een-cafe-een-creme-brulee'],
    ["L'été à Bruxelles", 'l-ete-a-bruxelles'],
    ['Ça va? Noël!', 'ca-va-noel'],
    ['Straße über Größe', 'strasse-uber-grosse'],
    ['Ærø og Œuvre', 'aero-og-oeuvre'],
    ['Łódź', 'lodz'],
    ['ﬁnal ½ draft', 'final-1-2-draft'],
    ['Storm 🌊 at sea 🚢', 'storm-at-sea'],
    ['snake_case and kebab-case', 'snake-case-and-kebab-case'],
    ['---', 'untitled'],
    ['?!…', 'untitled'],
    ['🌊🌊', 'untitled'],
    ['', 'untitled'],
    ['Москва', 'untitled'],
    ['2026', '2026'],
  ])('slugifies %j as %j', (title, slug) => {
    expect(slugify(title)).toBe(slug);
  });

  it('adds -1 to device names Windows reserves', () => {
    for (const [title, slug] of [
      ['Con', 'con-1'],
      ['AUX', 'aux-1'],
      ['nul', 'nul-1'],
      ['PRN!', 'prn-1'],
      ['COM1', 'com1-1'],
      ['lpt9', 'lpt9-1'],
    ]) {
      expect(slugify(title ?? '')).toBe(slug);
    }
    for (const title of [
      'Console',
      'Con man',
      'com10',
      'com0',
      'lpt',
      'Nullify',
    ]) {
      expect(slugify(title)).not.toMatch(/-1$/);
    }
    expect(slugify('Con man')).toBe('con-man');
  });

  it('cuts long titles at a dash boundary', () => {
    const title =
      'It was a dark and stormy night and the rain fell in torrents except at occasional intervals';
    const slug = slugify(title);
    expect(slug.length).toBeLessThanOrEqual(MAX_SLUG_LENGTH);
    expect(slug).toBe(
      'it-was-a-dark-and-stormy-night-and-the-rain-fell-in-torrents',
    );
  });

  it('keeps a word that ends exactly at the limit', () => {
    const title = `${'a'.repeat(59)} bcd`;
    expect(slugify(title)).toBe('a'.repeat(59));
    const exact = `${'a'.repeat(30)} ${'b'.repeat(29)} c`;
    expect(slugify(exact)).toBe(`${'a'.repeat(30)}-${'b'.repeat(29)}`);
  });

  it('hard-cuts a single very long word', () => {
    expect(slugify('x'.repeat(100))).toBe('x'.repeat(MAX_SLUG_LENGTH));
  });
});

describe('uniqueFileName', () => {
  it('names many files from one slug in a FileNameSet, without rescanning', () => {
    const names = new FileNameSet(['Notes.md', 'notes-3.md']);
    const has = vi.spyOn(names, 'has');
    const given: string[] = [];
    for (let i = 0; i < 2000; i++) {
      const name = uniqueFileName('notes', names);
      names.add(name);
      given.push(name);
    }
    expect(given.slice(0, 3)).toEqual([
      'notes-2.md',
      'notes-4.md',
      'notes-5.md',
    ]);
    expect(given[1999]).toBe('notes-2002.md');
    expect(names.has('NOTES-2002.MD')).toBe(true);
    // About two lookups per name, not one per name taken before it.
    expect(has.mock.calls.length).toBeLessThan(3 * 2000 + 10);
  });

  it('does not skip a name that was handed out but not added', () => {
    const names = new FileNameSet(['a.md']);
    expect(uniqueFileName('a', names)).toBe('a-2.md');
    expect(uniqueFileName('a', names)).toBe('a-2.md');
  });

  it('uses the slug when it is free', () => {
    expect(uniqueFileName('the-storm', new Set())).toBe('the-storm.md');
  });

  it('adds -2, -3 on collisions', () => {
    expect(uniqueFileName('the-storm', new Set(['the-storm.md']))).toBe(
      'the-storm-2.md',
    );
    expect(
      uniqueFileName(
        'the-storm',
        new Set(['the-storm.md', 'the-storm-2.md', 'other.md']),
      ),
    ).toBe('the-storm-3.md');
  });

  it('compares case-insensitively', () => {
    expect(uniqueFileName('the-storm', new Set(['The-Storm.md']))).toBe(
      'the-storm-2.md',
    );
    expect(
      uniqueFileName('the-storm', new Set(['the-storm.md', 'THE-STORM-2.MD'])),
    ).toBe('the-storm-3.md');
  });
});

describe('freeFileName', () => {
  it('keeps a free name', () => {
    expect(freeFileName('a.md', new Set(['b.md']))).toBe('a.md');
  });

  it('numbers before the extension', () => {
    expect(freeFileName('notes.txt', new Set(['NOTES.txt']))).toBe(
      'notes-2.txt',
    );
    expect(freeFileName('v1.2.md', new Set(['v1.2.md']))).toBe('v1.2-2.md');
  });

  it('handles names without an extension', () => {
    expect(freeFileName('README', new Set(['readme']))).toBe('README-2');
    expect(freeFileName('.hidden', new Set(['.hidden']))).toBe('.hidden-2');
  });

  it('accepts a custom extension in uniqueFileName', () => {
    expect(uniqueFileName('a', new Set(['a.txt']), '.txt')).toBe('a-2.txt');
  });
});
