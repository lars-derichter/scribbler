import { describe, expect, it } from 'vitest';
import {
  exportNameProblem,
  exportOutput,
  normalizeOutput,
  outputProblem,
  presetOutputProblem,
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

describe('exportOutput', () => {
  it('puts the name in exports/, as markdown', () => {
    expect(exportOutput('novel')).toBe('exports/novel.md');
    expect(exportOutput(' Mijn boek v1.2 ')).toBe('exports/Mijn boek v1.2.md');
    for (const name of ['novel.md', 'novel.docx', 'novel.PDF', 'novel.epub']) {
      expect(exportOutput(name)).toBe('exports/novel.md');
    }
  });
});

describe('exportNameProblem', () => {
  it('takes a file name every system takes', () => {
    for (const name of ['novel', 'Mijn boek', 'Café 2', 'v1.2', 'a.docx']) {
      expect(exportNameProblem(name)).toBeUndefined();
    }
  });

  it('refuses a path, a hidden file and what Windows refuses', () => {
    expect(exportNameProblem('  ')).toBe('Enter a name for the export.');
    expect(exportNameProblem('.md')).toBe('Enter a name for the export.');
    for (const name of ['../novel', 'drafts/novel', 'C:\\novel']) {
      expect(exportNameProblem(name)).toBe(
        'Enter a name without a folder: every export goes into exports/.',
      );
    }
    expect(exportNameProblem('.hidden')).toBe(
      "The name can't start with a dot.",
    );
    expect(exportNameProblem('what?')).toMatch(/any of these characters/);
    expect(exportNameProblem('Part 1: Sea')).toMatch(/any of these/);
    expect(exportNameProblem('CON.docx')).toBe(
      "Windows reserves the name 'CON'. Choose another one.",
    );
  });
});

describe('normalizeOutput', () => {
  it('normalizes paths inside the project', () => {
    expect(normalizeOutput('exports/novel.md')).toBe('exports/novel.md');
    expect(normalizeOutput(' ./exports//x/../novel.md ')).toBe(
      'exports/novel.md',
    );
    expect(normalizeOutput('exports\\novel.md')).toBe('exports/novel.md');
  });

  it('refuses paths that leave the project', () => {
    for (const path of [
      '',
      '.',
      '/tmp/x.md',
      'C:/x.md',
      'c:\\x.md',
      '../x.md',
      'exports/../../x.md',
    ]) {
      expect(normalizeOutput(path)).toBeUndefined();
    }
  });
});

describe('outputProblem', () => {
  const manifest = { sections };

  it('says what to do when a section has the exports folder', () => {
    const taken = [
      { id: 'out', title: 'Out', folder: 'Exports', children: [] },
    ];
    expect(outputProblem('exports/novel.md', { sections: taken })).toBe(
      'Every export goes into exports/, but that is the folder of the section Out. Rename that folder, change its name in scribbler.yaml too, then export again.',
    );
  });

  it('allows paths outside the section folders', () => {
    expect(outputProblem('exports/novel.md', manifest)).toBeUndefined();
    expect(outputProblem('novel.md', manifest)).toBeUndefined();
    expect(outputProblem('drafts/novel.md', manifest)).toBeUndefined();
    expect(outputProblem('notes/novel.md', manifest)).toBeUndefined();
  });

  it('refuses the manifest, scribbles and section folders', () => {
    expect(outputProblem('scribbler.yaml', manifest)).toMatch(
      /would overwrite scribbler\.yaml/,
    );
    expect(outputProblem('draft/one.md', manifest)).toBe(
      'The export would overwrite the scribble draft/one.md. Choose another output path, such as exports/export.md.',
    );
    expect(outputProblem('Draft/two.md', manifest)).toMatch(
      /overwrite the scribble Draft\/two\.md/,
    );
    expect(outputProblem('draft/export.md', manifest)).toBe(
      "The export can't go into draft/, the folder of the section Draft: it would show up there as an unlisted scribble. Choose another output path, such as exports/export.md.",
    );
    expect(outputProblem('Draft', manifest)).toBe(
      'The export would replace draft, the folder of the section Draft. Choose a file name for the export, such as exports/export.md.',
    );
    expect(outputProblem('notes/research/x.md', manifest)).toMatch(
      /can't go into notes\/research\//,
    );
  });
});

describe('presetOutputProblem', () => {
  it('allows markdown files outside dot folders', () => {
    for (const path of ['exports/book.md', 'book.MARKDOWN', 'out/x/a.md']) {
      expect(presetOutputProblem('Book', path)).toBeUndefined();
    }
  });

  it('refuses other files and anything under a dot', () => {
    expect(presetOutputProblem('Book', 'exports/book.docx')).toBe(
      "The output of the export preset 'Book' must be a markdown file (.md or .markdown), such as exports/book.md.",
    );
    expect(presetOutputProblem('Book', '.git/config')).toMatch(
      /must be a markdown file/,
    );
    for (const path of [
      '.git/hooks/x.md',
      'exports/.hidden.md',
      '.vscode/a.md',
    ]) {
      expect(presetOutputProblem('Book', path)).toMatch(
        /can't be in a folder or file whose name starts with a dot/,
      );
    }
  });
});
