import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  isInstalled,
  type Platform,
  registryName,
  systemFontFolders,
  userFontFolder,
  type WritingFont,
} from '../../core/fonts';
import { showInfo } from '../notify';
import type { Services } from '../services';

/**
 * Downloads a writing font and installs it for the user, in the per-user
 * font folder that needs no administrator. Nothing is fetched until the
 * writer says so, every file is checked against its SHA-256 before any is
 * written, and the addresses are Scribbler's own, never a project's.
 */

/** Test hooks: a stand-in for the network and for the font folders. */
export const fontHooks: {
  fetch?: (url: string) => Promise<Uint8Array>;
  userFolder?: string;
  systemFolders?: string[];
} = {};

function platform(): Platform {
  return process.platform === 'win32' || process.platform === 'darwin'
    ? process.platform
    : 'linux';
}

function userFolder(): string {
  return (
    fontHooks.userFolder ??
    path.join(
      ...userFontFolder(platform(), {
        home: os.homedir(),
        ...(process.env.LOCALAPPDATA
          ? { localAppData: process.env.LOCALAPPDATA }
          : {}),
      }),
    )
  );
}

function systemFolders(): string[] {
  return (
    fontHooks.systemFolders ??
    systemFontFolders(platform(), {
      home: os.homedir(),
      ...(process.env.WINDIR ? { windir: process.env.WINDIR } : {}),
    }).map((parts) => path.join(...parts))
  );
}

/** Font file names in `folder` and the folders below it, a few levels deep. */
async function fontFiles(folder: string, depth = 3): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  const names: string[] = [];
  for (const entry of entries) {
    if (entry.isFile()) {
      names.push(entry.name);
    } else if (entry.isDirectory() && depth > 0) {
      names.push(
        ...(await fontFiles(path.join(folder, entry.name), depth - 1)),
      );
    }
  }
  return names;
}

/** Whether `font` is installed for the user or the system. */
export async function fontInstalled(font: WritingFont): Promise<boolean> {
  for (const folder of [userFolder(), ...systemFolders()]) {
    if (isInstalled(font, await fontFiles(folder))) {
      return true;
    }
  }
  return false;
}

async function download(url: string): Promise<Uint8Array> {
  if (fontHooks.fetch) {
    return fontHooks.fetch(url);
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Downloads every file of `font`, checks it, and writes it to the user font
 * folder. All files are checked before the first is written, so a bad
 * download installs nothing.
 */
export async function installFont(font: WritingFont): Promise<void> {
  const files: { name: string; bytes: Uint8Array; style: string }[] = [];
  for (const file of font.files) {
    const bytes = await download(file.url);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== file.sha256) {
      throw new Error(
        `${file.name} is not the file Scribbler expected (its checksum differs), so nothing was installed.`,
      );
    }
    files.push({ name: file.name, bytes, style: file.style });
  }
  const folder = userFolder();
  await fs.mkdir(folder, { recursive: true });
  for (const [index, file] of files.entries()) {
    const target = path.join(folder, file.name);
    await fs.writeFile(target, file.bytes, { flag: 'w' });
    if (platform() === 'win32' && !fontHooks.userFolder) {
      await run('reg', [
        'add',
        'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
        '/v',
        registryName(font, font.files[index]!),
        '/t',
        'REG_SZ',
        '/d',
        target,
        '/f',
      ]);
    }
  }
  if (platform() === 'linux' && !fontHooks.userFolder) {
    // Without a fresh cache, programs started before the install miss it.
    await run('fc-cache', ['-f', folder]).catch(() => undefined);
  }
}

function run(program: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(program, args, { windowsHide: true }, (error) => {
      if (error) {
        reject(new Error(`${program} failed: ${error.message}`));
      } else {
        resolve();
      }
    });
  });
}

/**
 * Offers to download and install `font`; true once it is installed. Says
 * where it comes from and what it costs before anything is fetched.
 */
export async function offerFont(
  services: Services,
  font: WritingFont,
  message = `${font.family} isn't installed on this computer.`,
): Promise<boolean> {
  const install = 'Download and Install';
  const answer = await services.prompter.choose({
    message,
    detail: `Scribbler can download ${font.family} (${font.files.length} files, free under the SIL Open Font License) from its own repository on GitHub and install it for your user account. Until then, scribbles use the next font in the list.`,
    actions: [install],
  });
  if (answer !== install) {
    return false;
  }
  await installWithProgress(font);
  return true;
}

/**
 * Installs `font` with a progress notification, then offers Reload Window,
 * which the editor needs before it draws with a new font.
 */
export async function installWithProgress(font: WritingFont): Promise<void> {
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Installing ${font.family}`,
    },
    () => installFont(font),
  );
  showInfo(`Installed ${font.family}. Reload the window to use it.`, [
    {
      title: 'Reload Window',
      run: () =>
        vscode.commands.executeCommand('workbench.action.reloadWindow'),
    },
  ]);
}
