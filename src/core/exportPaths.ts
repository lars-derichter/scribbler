/**
 * Where an export may go. Paths are relative to the project folder, with `/`
 * between segments.
 */
import type { Manifest } from './manifest/types';
import { isReservedName } from './slug';

/** The manifest's file name, which no export may overwrite. */
const MANIFEST = 'scribbler.yaml';

/**
 * The project's folder for exports. Every export goes there, so the Exports
 * view and `.gitignore` have one place to look at.
 */
export const EXPORTS_FOLDER = 'exports';

/** Whether `path` (normalized) is a file in the exports folder. */
export function inExports(path: string): boolean {
  return path.startsWith(`${EXPORTS_FOLDER}/`);
}

/**
 * The markdown file of an export called `name`, as typed: an extension the
 * writer added is left out (`novel.docx` is `exports/novel.md`).
 */
export function exportOutput(name: string): string {
  return `${EXPORTS_FOLDER}/${exportStem(name)}.md`;
}

function exportStem(name: string): string {
  return name.trim().replace(/\.(?:md|markdown|docx|epub|pdf)$/i, '');
}

/**
 * Why `name` can't name an export, or undefined when it can: it is a file
 * name that Windows, macOS and Linux all take, not a path.
 */
export function exportNameProblem(name: string): string | undefined {
  const stem = exportStem(name);
  if (stem === '') {
    return 'Enter a name for the export.';
  }
  if (/[\\/]/.test(stem)) {
    return `Enter a name without a folder: every export goes into ${EXPORTS_FOLDER}/.`;
  }
  if (stem.startsWith('.')) {
    return "The name can't start with a dot.";
  }
  // eslint-disable-next-line no-control-regex
  if (/[<>:"|?*\u0000-\u001f]/.test(stem)) {
    return 'The name can\'t hold any of these characters: < > : " | ? *';
  }
  if (isReservedName(stem)) {
    return `Windows reserves the name '${stem}'. Choose another one.`;
  }
  return undefined;
}

/**
 * A preset's output path in normal form (`./exports//a.md` is `exports/a.md`),
 * or undefined when it does not stay inside the project folder: an
 * absolute path, a drive letter, or `..` that climbs out.
 */
export function normalizeOutput(output: string): string | undefined {
  const path = output.trim().replace(/\\/g, '/');
  if (path === '' || path.startsWith('/') || /^[A-Za-z]:/.test(path)) {
    return undefined;
  }
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (segments.length === 0) {
        return undefined;
      }
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments.length > 0 ? segments.join('/') : undefined;
}

/**
 * Why a preset may not write to `output` (normalized), or undefined when it
 * may. A preset comes from the manifest, which may come from someone else,
 * and exports write even in an untrusted workspace: so its output must be a
 * markdown file, and no folder or file on the way may start with a dot
 * (`.git/config`, `.vscode/settings.json` hold settings, some of which run
 * code).
 */
export function presetOutputProblem(
  name: string,
  output: string,
): string | undefined {
  if (!/\.(?:md|markdown)$/i.test(output)) {
    return `The output of the export preset '${name}' must be a markdown file (.md or .markdown), such as exports/book.md.`;
  }
  if (output.split('/').some((segment) => segment.startsWith('.'))) {
    return `The output of the export preset '${name}' can't be in a folder or file whose name starts with a dot (${output}): those hold settings, not exports. Choose a path such as exports/book.md.`;
  }
  return undefined;
}

/**
 * Why an export may not write to `output` (normalized, relative to the
 * project folder), or undefined when it may: not over the manifest, not
 * over a scribble, and not into a section folder, where the output would
 * show up as an unlisted scribble. Folder names compare without case, as
 * the manifest compares them.
 */
export function outputProblem(
  output: string,
  manifest: Pick<Manifest, 'sections'>,
): string | undefined {
  const lower = output.toLowerCase();
  const taken = manifest.sections.find(
    (section) => section.folder.toLowerCase() === EXPORTS_FOLDER,
  );
  if (taken && inExports(lower)) {
    return `Every export goes into ${EXPORTS_FOLDER}/, but that is the folder of the section ${taken.title}. Rename that folder, change its name in ${MANIFEST} too, then export again.`;
  }
  if (lower === MANIFEST) {
    return `The export would overwrite ${MANIFEST}. Choose another output path, such as exports/export.md.`;
  }
  for (const section of manifest.sections) {
    const folder = section.folder.toLowerCase();
    if (lower === folder) {
      return `The export would replace ${section.folder}, the folder of the section ${section.title}. Choose a file name for the export, such as exports/export.md.`;
    }
    if (!lower.startsWith(`${folder}/`)) {
      continue;
    }
    const rest = lower.slice(folder.length + 1);
    if (hasFile(section, rest)) {
      return `The export would overwrite the scribble ${output}. Choose another output path, such as exports/export.md.`;
    }
    return `The export can't go into ${section.folder}/, the folder of the section ${section.title}: it would show up there as an unlisted scribble. Choose another output path, such as exports/export.md.`;
  }
  return undefined;
}

function hasFile(section: Manifest['sections'][number], name: string): boolean {
  const visit = (nodes: typeof section.children): boolean =>
    nodes.some(
      (node) => node.file.toLowerCase() === name || visit(node.children ?? []),
    );
  return visit(section.children);
}
