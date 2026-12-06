import { describe, expect, it } from 'vitest';
import {
  defaultOutput,
  normalizeOutput,
  outputProblem,
  presetOutputProblem,
  relativeTo,
} from './exportPaths';
import type { Section } from './manifest/types';

const sections: Section[] = [
  {
    id: 'draft',
    title: 'Draft',
    folder: 'draft',
    children: [
      { id: 'a', file: 'one.md', children: [{ id: 'b', file: 'Two.md' }] },
    ],
  },
  { id: 'notes', title: 'Notes', folder: 'notes/research', children: [] },
];

describe('defaultOutput', () => {
  it('is build/<slug>.md', () => {
    expect(defaultOutput('My Novel: Part 1')).toBe('build/my-novel-part-1.md');
    expect(defaultOutput('')).toBe('build/untitled.md');
  });
});

describe('normalizeOutput', () => {
  it('normalizes paths inside the project', () => {
    expect(normalizeOutput('build/novel.md')).toBe('build/novel.md');
    expect(normalizeOutput(' ./build//x/../novel.md ')).toBe('build/novel.md');
    expect(normalizeOutput('build\\novel.md')).toBe('build/novel.md');
  });

  it('refuses paths that leave the project', () => {
    for (const path of [
      '',
      '.',
      '/tmp/x.md',
      'C:/x.md',
      'c:\\x.md',
      '../x.md',
      'build/../../x.md',
    ]) {
      expect(normalizeOutput(path)).toBeUndefined();
    }
  });
});

describe('relativeTo', () => {
  it('gives the path inside the folder, or undefined', () => {
    expect(relativeTo('/p/novel', '/p/novel/build/a.md')).toBe('build/a.md');
    expect(relativeTo('/p/novel/', '/p/novel/a.md')).toBe('a.md');
    expect(relativeTo('/p/novel', '/p/novel-2/a.md')).toBeUndefined();
    expect(relativeTo('/p/novel', '/p/novel')).toBeUndefined();
  });
});

describe('outputProblem', () => {
  const manifest = { sections };

  it('allows paths outside the section folders', () => {
    expect(outputProblem('build/novel.md', manifest)).toBeUndefined();
    expect(outputProblem('novel.md', manifest)).toBeUndefined();
    expect(outputProblem('drafts/novel.md', manifest)).toBeUndefined();
    expect(outputProblem('notes/novel.md', manifest)).toBeUndefined();
  });

  it('refuses the manifest, scribbles and section folders', () => {
    expect(outputProblem('scribbles.yaml', manifest)).toMatch(
      /would overwrite scribbles\.yaml/,
    );
    expect(outputProblem('draft/one.md', manifest)).toBe(
      'The export would overwrite the scribble draft/one.md. Choose another output path, such as build/export.md.',
    );
    expect(outputProblem('Draft/two.md', manifest)).toMatch(
      /overwrite the scribble Draft\/two\.md/,
    );
    expect(outputProblem('draft/export.md', manifest)).toBe(
      "The export can't go into draft/, the folder of the section Draft: it would show up there as an unlisted scribble. Choose another output path, such as build/export.md.",
    );
    expect(outputProblem('notes/research/x.md', manifest)).toMatch(
      /can't go into notes\/research\//,
    );
  });
});

describe('presetOutputProblem', () => {
  it('allows markdown files outside dot folders', () => {
    for (const path of ['build/book.md', 'book.MARKDOWN', 'out/x/a.md']) {
      expect(presetOutputProblem('Book', path)).toBeUndefined();
    }
  });

  it('refuses other files and anything under a dot', () => {
    expect(presetOutputProblem('Book', 'build/book.docx')).toBe(
      "The output of the export preset 'Book' must be a markdown file (.md or .markdown), such as build/book.md.",
    );
    expect(presetOutputProblem('Book', '.git/config')).toMatch(
      /must be a markdown file/,
    );
    for (const path of [
      '.git/hooks/x.md',
      'build/.hidden.md',
      '.vscode/a.md',
    ]) {
      expect(presetOutputProblem('Book', path)).toMatch(
        /can't be in a folder or file whose name starts with a dot/,
      );
    }
  });
});
