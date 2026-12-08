import { describe, expect, it } from 'vitest';
import {
  autoRenameTarget,
  explicitTitle,
  fileNameFitsSlug,
  renameTarget,
} from './naming';

describe('explicitTitle', () => {
  it('leaves suggestions and comments in the title heading out', () => {
    expect(
      explicitTitle({
        titleMode: 'heading',
        body: '# The {~~Storm~>Gale~~}{>>Hmm<<}\n',
        data: {},
      }),
    ).toBe('The Storm');
    expect(
      explicitTitle({ titleMode: 'heading', body: '# {++New++}\n', data: {} }),
    ).toBeUndefined();
  });

  it('reads the title heading in heading mode', () => {
    expect(
      explicitTitle({ titleMode: 'heading', body: '# The Storm\n', data: {} }),
    ).toBe('The Storm');
  });

  it('is undefined without a title heading', () => {
    expect(
      explicitTitle({ titleMode: 'heading', body: 'Text\n', data: {} }),
    ).toBeUndefined();
    expect(
      explicitTitle({ titleMode: 'heading', body: '#\n', data: {} }),
    ).toBeUndefined();
  });

  it('reads front matter in frontmatter mode', () => {
    expect(
      explicitTitle({
        titleMode: 'frontmatter',
        body: '# Ignored\n',
        data: { title: ' Calm ' },
      }),
    ).toBe('Calm');
    expect(
      explicitTitle({ titleMode: 'frontmatter', body: '', data: {} }),
    ).toBeUndefined();
  });
});

describe('fileNameFitsSlug', () => {
  it('accepts the slug and its collision variants', () => {
    expect(fileNameFitsSlug('the-storm.md', 'the-storm')).toBe(true);
    expect(fileNameFitsSlug('The-Storm.MD', 'the-storm')).toBe(true);
    expect(fileNameFitsSlug('the-storm-12.md', 'the-storm')).toBe(true);
  });

  it('accepts a variant only while the plain name is taken', () => {
    expect(fileNameFitsSlug('chapter-2.md', 'chapter', new Set())).toBe(false);
    expect(
      fileNameFitsSlug('chapter-2.md', 'chapter', new Set(['chapter-2.md'])),
    ).toBe(false);
    expect(
      fileNameFitsSlug('chapter-2.md', 'chapter', new Set(['Chapter.md'])),
    ).toBe(true);
    expect(fileNameFitsSlug('chapter.md', 'chapter', new Set())).toBe(true);
  });

  it('accepts a .markdown file the same way', () => {
    expect(fileNameFitsSlug('the-storm.markdown', 'the-storm')).toBe(true);
    expect(fileNameFitsSlug('The-Storm-3.Markdown', 'the-storm')).toBe(true);
    expect(
      fileNameFitsSlug(
        'chapter-2.markdown',
        'chapter',
        new Set(['chapter.markdown']),
      ),
    ).toBe(true);
  });

  it('rejects other names', () => {
    expect(fileNameFitsSlug('the-storm-a.md', 'the-storm')).toBe(false);
    expect(fileNameFitsSlug('storm.md', 'the-storm')).toBe(false);
    expect(fileNameFitsSlug('the-storm.txt', 'the-storm')).toBe(false);
  });
});

describe('renameTarget', () => {
  it('is undefined when the name fits', () => {
    expect(
      renameTarget({
        fileName: 'the-storm.md',
        title: 'The Storm',
        taken: new Set(['the-storm.md']),
      }),
    ).toBeUndefined();
    expect(
      renameTarget({
        fileName: 'the-storm-2.md',
        title: 'The Storm',
        taken: new Set(['The-Storm.md', 'the-storm-2.md']),
      }),
    ).toBeUndefined();
  });

  it('drops a number that is no longer needed', () => {
    expect(
      renameTarget({
        fileName: 'chapter-2.md',
        title: 'Chapter',
        taken: new Set(['chapter-2.md']),
      }),
    ).toBe('chapter.md');
  });

  it('picks a free slug name, ignoring the own name', () => {
    expect(
      renameTarget({
        fileName: 'untitled.md',
        title: 'The Storm',
        taken: new Set(['untitled.md', 'The-Storm.md']),
      }),
    ).toBe('the-storm-2.md');
  });

  it('keeps the .markdown extension of a .markdown scribble', () => {
    expect(
      renameTarget({
        fileName: 'storm.markdown',
        title: 'Storm',
        taken: new Set(['storm.markdown']),
      }),
    ).toBeUndefined();
    expect(
      renameTarget({
        fileName: 'storm.markdown',
        title: 'Calm',
        taken: new Set(['storm.markdown']),
      }),
    ).toBe('calm.markdown');
    expect(
      autoRenameTarget({
        previousTitle: 'Storm',
        title: 'Calm Sea',
        fileName: 'Storm.MARKDOWN',
        taken: new Set(['Storm.MARKDOWN']),
      }),
    ).toBe('calm-sea.markdown');
  });

  it('ignores case when the name fits', () => {
    expect(
      renameTarget({ fileName: 'Storm.md', title: 'storm!', taken: new Set() }),
    ).toBeUndefined();
  });
});

describe('autoRenameTarget', () => {
  const taken = new Set(['untitled.md']);

  it('renames when the explicit title changed', () => {
    expect(
      autoRenameTarget({
        previousTitle: 'Untitled',
        title: 'Calm Sea',
        fileName: 'untitled.md',
        taken,
      }),
    ).toBe('calm-sea.md');
  });

  it('does nothing when the title did not change', () => {
    expect(
      autoRenameTarget({
        previousTitle: 'Calm Sea',
        title: 'Calm Sea',
        fileName: 'untitled.md',
        taken,
      }),
    ).toBeUndefined();
  });

  it('does nothing without an explicit title', () => {
    expect(
      autoRenameTarget({
        previousTitle: 'Untitled',
        title: undefined,
        fileName: 'untitled.md',
        taken,
      }),
    ).toBeUndefined();
  });

  it('renames collision variants of the previous title', () => {
    expect(
      autoRenameTarget({
        previousTitle: 'The Storm',
        title: 'Calm Sea',
        fileName: 'the-storm-2.md',
        taken,
      }),
    ).toBe('calm-sea.md');
  });

  it('keeps names the writer chose', () => {
    expect(
      autoRenameTarget({
        previousTitle: 'Opening',
        title: 'Prologue',
        fileName: '01-opening.md',
        taken,
      }),
    ).toBeUndefined();
  });

  it('does nothing without a previous explicit title', () => {
    expect(
      autoRenameTarget({
        previousTitle: undefined,
        title: 'Research Notes',
        fileName: 'notes.md',
        taken,
      }),
    ).toBeUndefined();
  });

  it('does nothing when the name already fits the new title', () => {
    expect(
      autoRenameTarget({
        previousTitle: 'Calm sea',
        title: 'Calm Sea',
        fileName: 'calm-sea.md',
        taken,
      }),
    ).toBeUndefined();
  });
});
