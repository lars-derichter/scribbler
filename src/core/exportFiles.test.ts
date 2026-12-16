import { describe, expect, it } from 'vitest';
import { exportKind, sortExports } from './exportFiles';

describe('sortExports', () => {
  it('puts the newest first, then goes by name', () => {
    const files = [
      { path: 'b.md', time: 1 },
      { path: 'old.md', time: 0 },
      { path: 'a.docx', time: 1 },
      { path: 'sub/new.pdf', time: 2 },
    ];
    expect(sortExports(files).map(({ path }) => path)).toEqual([
      'sub/new.pdf',
      'a.docx',
      'b.md',
      'old.md',
    ]);
    expect(files[0]?.path).toBe('b.md');
  });
});

describe('exportKind', () => {
  it('goes by the extension, whatever its case', () => {
    expect(exportKind('novel.md').id).toBe('markdown');
    expect(exportKind('sub/novel.markdown').id).toBe('markdown');
    expect(exportKind('Novel.DOCX').id).toBe('docx');
    expect(exportKind('novel.epub').name).toBe('EPUB e-book');
    expect(exportKind('novel.pdf').name).toBe('PDF');
    expect(exportKind('v1.2/novel').name).toBe('File');
    expect(exportKind('novel.xyz').id).toBe('other');
  });
});
