import { describe, expect, it } from 'vitest';
import {
  fontOfStack,
  isInstalled,
  isSerifStack,
  registryName,
  systemFontFolders,
  userFontFolder,
  WRITING_FONTS,
  wrapColumn,
} from './fonts';

const [courier, duo, serif] = WRITING_FONTS as [
  (typeof WRITING_FONTS)[number],
  (typeof WRITING_FONTS)[number],
  (typeof WRITING_FONTS)[number],
];

describe('WRITING_FONTS', () => {
  it('pins every file to a commit with a SHA-256', () => {
    for (const font of WRITING_FONTS) {
      expect(font.files.map((file) => file.style)).toEqual([
        'Regular',
        'Italic',
        'Bold',
        'Bold Italic',
      ]);
      for (const file of font.files) {
        expect(file.url).toMatch(
          /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[0-9a-f]{40}\//,
        );
        expect(file.url.endsWith(encodeURI(file.name))).toBe(true);
        expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
      expect(font.stack.startsWith(`'${font.family}'`)).toBe(true);
    }
  });
});

describe('fontOfStack and isSerifStack', () => {
  it('finds the writing font a stack starts with', () => {
    expect(fontOfStack("'Courier Prime', 'Courier New', monospace")).toBe(
      courier,
    );
    expect(fontOfStack('"iA Writer Duo S", monospace')).toBe(duo);
    expect(fontOfStack('source serif 4')).toBe(serif);
    expect(fontOfStack("Menlo, 'Courier Prime'")).toBeUndefined();
    expect(fontOfStack(undefined)).toBeUndefined();
  });

  it('knows a serif by the writing font or a final serif', () => {
    expect(isSerifStack(serif.stack)).toBe(true);
    expect(isSerifStack(courier.stack)).toBe(false);
    expect(isSerifStack('Charter, serif')).toBe(true);
    expect(isSerifStack('Inter, sans-serif')).toBe(false);
    expect(isSerifStack(42)).toBe(false);
  });

  it('gives a serif eight more columns', () => {
    expect(wrapColumn(76, false)).toBe(76);
    expect(wrapColumn(76, true)).toBe(84);
  });
});

describe('isInstalled', () => {
  it('matches file names without case, spaces or dashes', () => {
    expect(isInstalled(courier, ['Courier Prime Bold.ttf'])).toBe(true);
    expect(isInstalled(courier, ['CourierPrime-Regular.ttf'])).toBe(true);
    expect(isInstalled(serif, ['SourceSerif4[opsz,wght].ttf'])).toBe(true);
    expect(isInstalled(duo, ['iAWriterDuoS-Regular.TTF'])).toBe(true);
  });

  it('does not take another family or a non-font for it', () => {
    expect(isInstalled(duo, ['iAWriterDuoV.ttf', 'iAWriterMonoS.ttf'])).toBe(
      false,
    );
    expect(isInstalled(courier, ['Courier New.ttf', 'courierprime.txt'])).toBe(
      false,
    );
    expect(isInstalled(serif, [])).toBe(false);
  });
});

describe('font folders', () => {
  it('puts a user font where no administrator is needed', () => {
    expect(userFontFolder('darwin', { home: '/Users/anna' })).toEqual([
      '/Users/anna',
      'Library',
      'Fonts',
    ]);
    expect(
      userFontFolder('win32', {
        home: 'C:\\Users\\anna',
        localAppData: 'C:\\Users\\anna\\AppData\\Local',
      }),
    ).toEqual([
      'C:\\Users\\anna\\AppData\\Local',
      'Microsoft',
      'Windows',
      'Fonts',
    ]);
    expect(userFontFolder('win32', { home: 'C:\\Users\\anna' })[0]).toBe(
      'C:\\Users\\anna\\AppData\\Local',
    );
    expect(userFontFolder('linux', { home: '/home/anna' })).toEqual([
      '/home/anna',
      '.local',
      'share',
      'fonts',
    ]);
  });

  it('lists the system font folders', () => {
    expect(systemFontFolders('darwin', { home: '/Users/anna' })).toContainEqual(
      ['/Library/Fonts'],
    );
    expect(systemFontFolders('win32', { home: 'C:\\Users\\anna' })).toEqual([
      ['C:\\Windows', 'Fonts'],
    ]);
    expect(systemFontFolders('linux', { home: '/home/anna' })).toContainEqual([
      '/home/anna',
      '.fonts',
    ]);
  });

  it('names a Windows registry value by family and style', () => {
    expect(registryName(courier, courier.files[0]!)).toBe(
      'Courier Prime (TrueType)',
    );
    expect(registryName(courier, courier.files[3]!)).toBe(
      'Courier Prime Bold Italic (TrueType)',
    );
  });
});
