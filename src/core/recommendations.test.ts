import { describe, expect, it } from 'vitest';
import {
  addRecommendations,
  missingExtensions,
  readRecommendations,
  removeRecommendations,
} from './recommendations';

describe('addRecommendations', () => {
  it('writes a new file', () => {
    expect(addRecommendations(undefined, ['a.one', 'b.two', 'A.ONE'])).toBe(
      '{\n  "recommendations": [\n    "a.one",\n    "b.two"\n  ]\n}\n',
    );
  });

  it('adds only what is missing and keeps comments', () => {
    const text =
      '// Shared with co-authors\n{\n  "recommendations": [\n    "Esbenp.Prettier-VSCode" // formatter\n  ]\n}\n';
    const result = addRecommendations(text, [
      'esbenp.prettier-vscode',
      'lars-derichter.scribbler',
    ]);
    expect(result).toContain('// Shared with co-authors');
    expect(result).toContain('// formatter');
    expect(readRecommendations(result)).toEqual([
      'Esbenp.Prettier-VSCode',
      'lars-derichter.scribbler',
    ]);
  });

  it('adds a recommendations list to a file without one', () => {
    const result = addRecommendations(
      '{ "unwantedRecommendations": ["x.y"] }',
      ['a.one'],
    );
    expect(readRecommendations(result)).toEqual(['a.one']);
    expect(result).toContain('"unwantedRecommendations"');
  });

  it('refuses to rewrite a broken file', () => {
    expect(() =>
      addRecommendations('{ "recommendations": [', ['a.one']),
    ).toThrow(/not valid JSON/);
  });
});

describe('removeRecommendations', () => {
  it('removes the given ids and keeps the rest', () => {
    const text =
      '{\n  // mine\n  "recommendations": ["mine.ext", "a.one", "B.Two"]\n}\n';
    const result = removeRecommendations(text, ['a.one', 'b.two']);
    expect(readRecommendations(result)).toEqual(['mine.ext']);
    expect(result).toContain('// mine');
  });

  it('leaves a file without those ids as it was', () => {
    const text = '{ "recommendations": ["mine.ext"] }';
    expect(removeRecommendations(text, ['a.one'])).toBe(text);
  });
});

describe('readRecommendations', () => {
  it('reads nothing from a broken or odd file', () => {
    expect(readRecommendations(undefined)).toEqual([]);
    expect(readRecommendations('{ broken')).toEqual([]);
    expect(readRecommendations('{ "recommendations": "a.one" }')).toEqual([]);
    expect(readRecommendations('{ "recommendations": ["a", 3] }')).toEqual([
      'a',
    ]);
  });
});

describe('missingExtensions', () => {
  it('keeps the picked order and each id once', () => {
    const installed = new Set(['lars-derichter.scribbler']);
    expect(
      missingExtensions(
        [
          'lars-derichter.scribbler',
          'esbenp.prettier-vscode',
          'Esbenp.Prettier-VSCode',
          'yzhang.markdown-all-in-one',
        ],
        (id) => installed.has(id),
      ),
    ).toEqual(['esbenp.prettier-vscode', 'yzhang.markdown-all-in-one']);
  });

  it('is empty when everything is installed', () => {
    expect(missingExtensions(['a.one'], () => true)).toEqual([]);
  });
});
