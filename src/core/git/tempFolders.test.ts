import { describe, expect, it } from 'vitest';
import {
  isTempFolderName,
  STALE_AFTER_MS,
  staleTempFolders,
} from './tempFolders';

const now = Date.UTC(2026, 11, 23, 12);
const old = now - STALE_AFTER_MS - 1;

describe('isTempFolderName', () => {
  it('knows the folders fs.mkdtemp makes for an index and for hooks', () => {
    expect(isTempFolderName('scribbler-index-a1B2c3')).toBe(true);
    expect(isTempFolderName('scribbler-no-hooks-XyZ789')).toBe(true);
  });

  it('leaves other names alone', () => {
    for (const name of [
      'scribbler-index-',
      'scribbler-index-abc',
      'scribbler-index-abcdefg',
      'scribbler-index-ab.cd1',
      'scribbler-drop-a1B2c3',
      'scribbler-outside-a1B2c3',
      'xscribbler-index-a1B2c3',
      'Scribbler-index-a1B2c3',
    ]) {
      expect(isTempFolderName(name), name).toBe(false);
    }
  });
});

describe('staleTempFolders', () => {
  it('lists the folders older than a day', () => {
    expect(
      staleTempFolders(
        [
          { name: 'scribbler-index-aaaaaa', directory: true, modified: old },
          { name: 'scribbler-index-bbbbbb', directory: true, modified: now },
          { name: 'scribbler-no-hooks-cccccc', directory: true, modified: old },
          { name: 'other', directory: true, modified: old },
        ],
        now,
      ),
    ).toEqual(['scribbler-index-aaaaaa', 'scribbler-no-hooks-cccccc']);
  });

  it('keeps a folder exactly a day old, and one from the future', () => {
    expect(
      staleTempFolders(
        [
          {
            name: 'scribbler-index-aaaaaa',
            directory: true,
            modified: now - STALE_AFTER_MS,
          },
          {
            name: 'scribbler-index-bbbbbb',
            directory: true,
            modified: now + 1000,
          },
        ],
        now,
      ),
    ).toEqual([]);
  });

  it('never lists a file or a link with such a name', () => {
    expect(
      staleTempFolders(
        [{ name: 'scribbler-index-aaaaaa', directory: false, modified: old }],
        now,
      ),
    ).toEqual([]);
  });

  it('takes another age', () => {
    expect(
      staleTempFolders(
        [
          {
            name: 'scribbler-index-aaaaaa',
            directory: true,
            modified: now - 2,
          },
        ],
        now,
        1,
      ),
    ).toEqual(['scribbler-index-aaaaaa']);
  });
});
