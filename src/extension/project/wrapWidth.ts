import * as os from 'node:os';
import * as vscode from 'vscode';
import {
  EDITORCONFIG_FILE,
  setMarkdownLineLength,
} from '../../core/editorConfig';
import {
  type FoundConfig,
  isPrettierConfig,
  PRETTIER_CONFIG_FILES,
  PRETTIERRC_FILE,
  prettierAdvice,
  PROJECT_PRETTIERRC,
} from '../../core/prettierConfig';
import { openFile } from '../editors';
import {
  exists,
  readText,
  readTextToRewrite,
  writeTextAtomic,
} from '../fsUtil';
import { showInfo } from '../notify';

/**
 * Writes the wrap width `width` where Prettier and other editors read it:
 * `max_line_length` in the project's `.editorconfig`, plus a `.prettierrc`
 * that turns on `proseWrap` when Prettier finds no config of its own. When
 * it does find one that keeps the width from working, says so and leaves
 * it alone.
 */
export async function writeWrapWidth(
  folder: vscode.Uri,
  width: number,
): Promise<void> {
  const editorConfig = vscode.Uri.joinPath(folder, EDITORCONFIG_FILE);
  let before: { text: string; bom: string } | undefined;
  if (await exists(editorConfig)) {
    before = await readTextToRewrite(editorConfig);
  }
  const after = setMarkdownLineLength(before?.text, width);
  if (after !== before?.text) {
    await writeTextAtomic(editorConfig, (before?.bom ?? '') + after, folder);
  }

  const advice = prettierAdvice(await findPrettierConfig(folder));
  const open = (path: string) => [
    {
      title: 'Open File',
      run: () => openFile(vscode.Uri.file(path)),
    },
  ];
  switch (advice.kind) {
    case 'write':
      await writeTextAtomic(
        vscode.Uri.joinPath(folder, PRETTIERRC_FILE),
        PROJECT_PRETTIERRC,
        folder,
      );
      break;
    case 'noProseWrap':
      showInfo(
        `Prettier takes its settings from ${shown(advice.path)}, which doesn't set proseWrap: always, so it won't wrap scribbles at ${width} columns.`,
        open(advice.path),
      );
      break;
    case 'printWidth':
      showInfo(
        `${shown(advice.path)} sets printWidth ${String(advice.width)} for markdown, so Prettier wraps scribbles at that width instead of ${width} columns.`,
        open(advice.path),
      );
      break;
    case 'fine':
    case 'unknown':
      break;
  }
}

/**
 * The config Prettier would use for a scribble in `folder`: the first
 * config file in the nearest folder, from `folder` up to the root that has
 * one. Undefined when there is none, or when the project is not on disk.
 */
async function findPrettierConfig(
  folder: vscode.Uri,
): Promise<FoundConfig | undefined> {
  if (folder.scheme !== 'file') {
    return undefined;
  }
  let dir = folder;
  for (;;) {
    for (const name of PRETTIER_CONFIG_FILES) {
      const uri = vscode.Uri.joinPath(dir, name);
      if (!(await exists(uri))) {
        continue;
      }
      const text = await readText(uri).catch(() => '');
      if (isPrettierConfig(name, text)) {
        return { path: uri.fsPath, name, text };
      }
    }
    const parent = vscode.Uri.joinPath(dir, '..');
    if (parent.path === dir.path) {
      return undefined;
    }
    dir = parent;
  }
}

/** A path for a message: with `~` for the home folder. */
function shown(path: string): string {
  const home = os.homedir();
  return path.startsWith(home + (home.endsWith('/') ? '' : '/')) ||
    path.startsWith(`${home}\\`)
    ? `~${path.slice(home.length)}`
    : path;
}
