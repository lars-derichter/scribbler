/**
 * Where an export may go. Paths are relative to the project folder, with `/`
 * between segments.
 */
import type { Manifest } from './manifest/types';
import { slugify } from './slug';

/** The manifest's file name, which no export may overwrite. */
const MANIFEST = 'scribbles.yaml';

/** The output an ad hoc export suggests: `build/<project-slug>.md`. */
export function defaultOutput(projectTitle: string): string {
  return `build/${slugify(projectTitle)}.md`;
}

/**
 * A preset's output path in normal form (`./build//a.md` is `build/a.md`),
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
    return `The output of the export preset '${name}' must be a markdown file (.md or .markdown), such as build/book.md.`;
  }
  if (output.split('/').some((segment) => segment.startsWith('.'))) {
    return `The output of the export preset '${name}' can't be in a folder or file whose name starts with a dot (${output}): those hold settings, not exports. Choose a path such as build/book.md.`;
  }
  return undefined;
}

/**
 * `file` relative to `folder` (both absolute paths with `/`), or undefined
 * when it lies outside. Case matters, as on the disk Scribbles cannot know.
 */
export function relativeTo(folder: string, file: string): string | undefined {
  const base = folder.endsWith('/') ? folder : `${folder}/`;
  return file.startsWith(base) ? file.slice(base.length) : undefined;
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
  if (lower === MANIFEST) {
    return `The export would overwrite ${MANIFEST}. Choose another output path, such as build/export.md.`;
  }
  for (const section of manifest.sections) {
    const folder = section.folder.toLowerCase();
    if (!lower.startsWith(`${folder}/`)) {
      continue;
    }
    const rest = lower.slice(folder.length + 1);
    if (hasFile(section, rest)) {
      return `The export would overwrite the scribble ${output}. Choose another output path, such as build/export.md.`;
    }
    return `The export can't go into ${section.folder}/, the folder of the section ${section.title}: it would show up there as an unlisted scribble. Choose another output path, such as build/export.md.`;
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
