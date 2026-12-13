import { describe, expect, it } from 'vitest';
import {
  dictionaryExtensions,
  readSpellingLanguage,
  setSpellingLanguage,
  SPELLING_LANGUAGES,
  spellingLanguageFor,
} from './spellingConfig';

describe('setSpellingLanguage', () => {
  it('writes a new cspell.json', () => {
    expect(setSpellingLanguage(undefined, 'nl,en-GB')).toBe(
      '{\n  "version": "0.2",\n  "language": "nl,en-GB"\n}\n',
    );
  });

  it('sets only the language and keeps words and comments', () => {
    const text =
      '{\n  // the book\'s own words\n  "version": "0.2",\n  "language": "en",\n  "words": ["Pandoc"],\n}\n';
    const result = setSpellingLanguage(text, 'nl');
    expect(readSpellingLanguage(result)).toBe('nl');
    expect(result).toContain("// the book's own words");
    expect(result).toContain('"words": ["Pandoc"]');
    expect(
      readSpellingLanguage(setSpellingLanguage('{ "words": [] }', 'de')),
    ).toBe('de');
  });

  it('refuses to rewrite a broken file', () => {
    expect(() => setSpellingLanguage('{ "language": ', 'nl')).toThrow(
      /not valid JSON/,
    );
  });
});

describe('dictionaryExtensions', () => {
  it('names the dictionary each language needs', () => {
    expect(dictionaryExtensions('en')).toEqual([]);
    expect(dictionaryExtensions('nl,en-GB')).toEqual([
      'streetsidesoftware.code-spell-checker-dutch',
      'streetsidesoftware.code-spell-checker-british-english',
    ]);
    expect(dictionaryExtensions('fr-CA, fr')).toEqual([
      'streetsidesoftware.code-spell-checker-french',
    ]);
  });

  it('has a dictionary or English (US) for every language offered', () => {
    for (const language of SPELLING_LANGUAGES) {
      expect(
        language.id === 'en' || dictionaryExtensions(language.id).length > 0,
      ).toBe(true);
    }
  });
});

describe('spellingLanguageFor', () => {
  it('follows pandoc lang', () => {
    expect(spellingLanguageFor('nl-BE')).toBe('nl');
    expect(spellingLanguageFor('en-GB')).toBe('en-GB');
    expect(spellingLanguageFor('en-US')).toBe('en');
    expect(spellingLanguageFor('de')).toBe('de');
    expect(spellingLanguageFor('ja')).toBeUndefined();
    expect(spellingLanguageFor(undefined)).toBeUndefined();
  });
});
