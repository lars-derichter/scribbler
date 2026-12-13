/**
 * The writing fonts Scribbler can install. VS Code's editor draws only with
 * fonts installed on the system, so a typeface a project names is of use
 * only once it is installed. Every file comes from the font's own
 * repository at a fixed commit and is checked against its SHA-256 before it
 * is written, so a download can't be swapped. All three are under the SIL
 * Open Font License 1.1.
 */

export interface FontFile {
  /** The file name it is installed under. */
  name: string;
  url: string;
  sha256: string;
  /** The style, as Windows lists it in the registry (`Bold Italic`). */
  style: 'Regular' | 'Italic' | 'Bold' | 'Bold Italic';
}

export interface WritingFont {
  id: 'typewriter' | 'duospace' | 'serif';
  /** The family name editors know it by. */
  family: string;
  /** The `editor.fontFamily` value: the family with fallbacks. */
  stack: string;
  /** Serifs wrap by average character width: they need more columns. */
  serif: boolean;
  description: string;
  licence: string;
  files: FontFile[];
}

const COURIER =
  'https://raw.githubusercontent.com/quoteunquoteapps/CourierPrime/7fd585a2dd4c1612c79b3308e300923d1c13df93';
const IA =
  'https://raw.githubusercontent.com/iaolo/iA-Fonts/c6588670c71e9ac628acc27b72cde4bf12726b7f/iA%20Writer%20Duo';
const SOURCE =
  'https://raw.githubusercontent.com/adobe-fonts/source-serif/80d3f8894c09c937bebfa9011247d2e1c79fd6f4';

export const WRITING_FONTS: readonly WritingFont[] = [
  {
    id: 'typewriter',
    family: 'Courier Prime',
    stack: "'Courier Prime', 'Courier New', monospace",
    serif: false,
    description: 'A typewriter face, made for screenplays',
    licence: `${COURIER}/OFL.txt`,
    files: [
      {
        name: 'CourierPrime-Regular.ttf',
        url: `${COURIER}/fonts/ttf/CourierPrime-Regular.ttf`,
        sha256:
          '72f793376f8e2841656bf21d77a5de010f2929bd6956a22ee848ad0c7eb978af',
        style: 'Regular',
      },
      {
        name: 'CourierPrime-Italic.ttf',
        url: `${COURIER}/fonts/ttf/CourierPrime-Italic.ttf`,
        sha256:
          'f1b9a5829789f7e56432a9f3bc7665ef4531dbba1c112639e48bef39621a006b',
        style: 'Italic',
      },
      {
        name: 'CourierPrime-Bold.ttf',
        url: `${COURIER}/fonts/ttf/CourierPrime-Bold.ttf`,
        sha256:
          'ff1f38786c849d1c41fa8e447960abdb2bd75fdfb0cfcdeb524fad65a5af3638',
        style: 'Bold',
      },
      {
        name: 'CourierPrime-BoldItalic.ttf',
        url: `${COURIER}/fonts/ttf/CourierPrime-BoldItalic.ttf`,
        sha256:
          '3355273f3ea6d6362658f9564f4e83d59e156cf1a182e3c1592b5c5943627dcc',
        style: 'Bold Italic',
      },
    ],
  },
  {
    id: 'duospace',
    family: 'iA Writer Duo S',
    stack: "'iA Writer Duo S', monospace",
    serif: false,
    description: 'Monospaced, with wider m, w and M, W',
    licence: `${IA}/LICENSE.md`,
    files: [
      {
        name: 'iAWriterDuoS-Regular.ttf',
        url: `${IA}/Static/iAWriterDuoS-Regular.ttf`,
        sha256:
          '454a20d2b4569ba66810f0f710bb022065cbaac11c82fdcef677545ab27329f2',
        style: 'Regular',
      },
      {
        name: 'iAWriterDuoS-Italic.ttf',
        url: `${IA}/Static/iAWriterDuoS-Italic.ttf`,
        sha256:
          '8e15abab476026abd362d079fd519e9c1220e0ab32b3ce3e4c13695af53e7153',
        style: 'Italic',
      },
      {
        name: 'iAWriterDuoS-Bold.ttf',
        url: `${IA}/Static/iAWriterDuoS-Bold.ttf`,
        sha256:
          '779963585007973753ba1c4aa85d67b21c29854c1f9730411d80dc0c879b0908',
        style: 'Bold',
      },
      {
        name: 'iAWriterDuoS-BoldItalic.ttf',
        url: `${IA}/Static/iAWriterDuoS-BoldItalic.ttf`,
        sha256:
          '830443f3ec75a277ec00917a7ed0523a93869ea9a7ea5f8d9f1d643b25b6cd47',
        style: 'Bold Italic',
      },
    ],
  },
  {
    id: 'serif',
    family: 'Source Serif 4',
    stack: "'Source Serif 4', Charter, serif",
    serif: true,
    description: 'A book serif',
    licence: `${SOURCE}/LICENSE.md`,
    files: [
      {
        name: 'SourceSerif4-Regular.ttf',
        url: `${SOURCE}/TTF/SourceSerif4-Regular.ttf`,
        sha256:
          'e5a4ee6a3d87bb9024796be390c6771e2a0eb1883dae25effaf57ca01668e24b',
        style: 'Regular',
      },
      {
        name: 'SourceSerif4-It.ttf',
        url: `${SOURCE}/TTF/SourceSerif4-It.ttf`,
        sha256:
          '9d2950a8f1da66e21502c35d646a1d2148e79f9ea43fd2158cf02f5232e7f430',
        style: 'Italic',
      },
      {
        name: 'SourceSerif4-Bold.ttf',
        url: `${SOURCE}/TTF/SourceSerif4-Bold.ttf`,
        sha256:
          '7cf4f4e1ad74f45058d5bc61716b82560442fbdcd9d3654d2dea96bf6c683d86',
        style: 'Bold',
      },
      {
        name: 'SourceSerif4-BoldIt.ttf',
        url: `${SOURCE}/TTF/SourceSerif4-BoldIt.ttf`,
        sha256:
          '7b215b37f8873f5579f3f8d2ded3ca7c588e2f435cd996605ebfc5befe2cd5eb',
        style: 'Bold Italic',
      },
    ],
  },
];

/** The extra columns a serif needs to show as many words per line. */
export const SERIF_EXTRA_COLUMNS = 8;

/** The soft-wrap column for `wrap`, in a font that is or isn't a serif. */
export function wrapColumn(wrap: number, serif: boolean): number {
  return serif ? wrap + SERIF_EXTRA_COLUMNS : wrap;
}

/** The writing font whose family a font stack starts with, if any. */
export function fontOfStack(stack: unknown): WritingFont | undefined {
  if (typeof stack !== 'string') {
    return undefined;
  }
  const first = stack
    .split(',')[0]
    ?.trim()
    .replace(/^['"]|['"]$/g, '');
  return WRITING_FONTS.find(
    (font) => font.family.toLowerCase() === first?.toLowerCase(),
  );
}

/** Whether a font stack is a serif: a writing font's own say, or `serif`. */
export function isSerifStack(stack: unknown): boolean {
  const font = fontOfStack(stack);
  if (font) {
    return font.serif;
  }
  return typeof stack === 'string' && /(^|,)\s*serif\s*$/.test(stack);
}

export type Platform = 'darwin' | 'win32' | 'linux';

/**
 * The folder a user's own fonts go in, which needs no administrator: the
 * path parts below `home` (macOS, Linux) or `%LOCALAPPDATA%` (Windows).
 */
export function userFontFolder(
  platform: Platform,
  env: { home: string; localAppData?: string },
): string[] {
  switch (platform) {
    case 'darwin':
      return [env.home, 'Library', 'Fonts'];
    case 'win32':
      return [
        env.localAppData ?? `${env.home}\\AppData\\Local`,
        'Microsoft',
        'Windows',
        'Fonts',
      ];
    case 'linux':
      return [env.home, '.local', 'share', 'fonts'];
  }
}

/** The folders the system's own fonts are in, searched to find a font. */
export function systemFontFolders(
  platform: Platform,
  env: { home: string; windir?: string },
): string[][] {
  switch (platform) {
    case 'darwin':
      return [['/Library/Fonts'], ['/System/Library/Fonts']];
    case 'win32':
      return [[env.windir ?? 'C:\\Windows', 'Fonts']];
    case 'linux':
      return [
        ['/usr/share/fonts'],
        ['/usr/local/share/fonts'],
        [env.home, '.fonts'],
      ];
  }
}

/**
 * Whether `font` is among installed font files `names` (from the user and
 * system font folders). A file counts when its name, without case, spaces,
 * dashes and underscores, starts with the family's name so written:
 * `Courier Prime Bold.ttf` and `CourierPrime-Bold.ttf` both count for
 * Courier Prime, `iAWriterDuoV.ttf` doesn't for iA Writer Duo S. No
 * substitute for reading the fonts' name tables, but no font scan either.
 */
export function isInstalled(
  font: WritingFont,
  names: Iterable<string>,
): boolean {
  const family = squash(font.family);
  for (const name of names) {
    if (/\.(ttf|otf|ttc)$/i.test(name) && squash(name).startsWith(family)) {
      return true;
    }
  }
  return false;
}

function squash(text: string): string {
  return text.toLowerCase().replace(/[\s_-]+/g, '');
}

/** The name Windows registers a font file under (`Courier Prime Bold`). */
export function registryName(font: WritingFont, file: FontFile): string {
  const style = file.style === 'Regular' ? '' : ` ${file.style}`;
  return `${font.family}${style} (TrueType)`;
}
