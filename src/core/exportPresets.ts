/**
 * Export presets: the compile options a preset asks for, what it selects in
 * words, and adding a preset to the manifest (Save as Preset).
 */
import type { CompileOptions } from './compile';
import { EXPORTS_FOLDER, inExports, normalizeOutput } from './exportPaths';
import type { CriticExport, ExportPreset, Manifest } from './manifest/types';
import { pandocOutputs, writesDocx } from './pandoc';
import { findNode } from './tree';

/** The compile options a preset asks for. */
export function presetOptions(preset: ExportPreset): CompileOptions {
  const options: CompileOptions = {};
  const { headings } = preset;
  if (headings?.baseLevel !== undefined) {
    options.baseLevel = headings.baseLevel;
  }
  if (headings?.emit !== undefined) {
    options.emit = headings.emit;
  }
  if (headings?.sectionTitles !== undefined) {
    options.sectionTitles = headings.sectionTitles;
  }
  if (preset.yamlHeader !== undefined) {
    options.yamlHeader = preset.yamlHeader;
  }
  if (preset.links !== undefined) {
    options.links = preset.links;
  }
  if (preset.critic !== undefined) {
    options.critic = preset.critic;
  }
  if (preset.metadata !== undefined) {
    options.metadata = preset.metadata;
  }
  return options;
}

/** A preset for an export: what it selected, where it went, how. */
export function presetFor(input: {
  name: string;
  select: readonly string[];
  output: string;
  options?: CompileOptions;
}): ExportPreset {
  const preset: ExportPreset = {
    name: input.name.trim(),
    select: [...input.select],
    output: input.output,
  };
  const options = input.options ?? {};
  const headings: NonNullable<ExportPreset['headings']> = {};
  if (options.baseLevel !== undefined) {
    headings.baseLevel = options.baseLevel;
  }
  if (options.emit !== undefined) {
    headings.emit = { ...options.emit };
  }
  if (options.sectionTitles !== undefined) {
    headings.sectionTitles = options.sectionTitles;
  }
  if (Object.keys(headings).length > 0) {
    preset.headings = headings;
  }
  if (options.yamlHeader !== undefined) {
    preset.yamlHeader = options.yamlHeader;
  }
  if (options.links !== undefined) {
    preset.links = options.links;
  }
  if (options.critic !== undefined) {
    preset.critic = options.critic;
  }
  if (options.metadata !== undefined) {
    preset.metadata = { ...options.metadata };
  }
  return preset;
}

/**
 * The manifest with the preset `name` set to make `critic` of
 * CriticMarkup, as an export saves the writer's answer.
 */
export function setPresetCritic(
  manifest: Manifest,
  name: string,
  critic: CriticExport,
): { ok: true; manifest: Manifest } | { ok: false; error: string } {
  const found = manifest.exports.find((preset) => preset.name === name);
  if (!found) {
    return {
      ok: false,
      error: `There is no export preset '${name}' in scribbler.yaml anymore, so Scribbler saved nothing.`,
    };
  }
  if (critic === 'word' && !writesDocx(found.pandoc?.args ?? [])) {
    return {
      ok: false,
      error: `The export preset '${name}' has no pandoc step that writes a .docx file, so it can't make Word tracked changes. Scribbler saved nothing.`,
    };
  }
  return {
    ok: true,
    manifest: {
      ...manifest,
      exports: manifest.exports.map((preset) =>
        preset.name === name ? { ...preset, critic } : preset,
      ),
    },
  };
}

/** Why `name` cannot name a new preset, or undefined when it can. */
export function presetNameProblem(
  name: string,
  presets: readonly Pick<ExportPreset, 'name'>[],
): string | undefined {
  const clean = name.trim();
  if (clean === '') {
    return 'Enter a name for the preset.';
  }
  if (presets.some((preset) => preset.name === clean)) {
    return `A preset called '${clean}' already exists. Pick another name.`;
  }
  return undefined;
}

/** The manifest with `preset` added at the end of its exports. */
export function addPreset(
  manifest: Manifest,
  preset: ExportPreset,
): { ok: true; manifest: Manifest } | { ok: false; error: string } {
  const problem = presetNameProblem(preset.name, manifest.exports);
  if (problem) {
    return { ok: false, error: problem };
  }
  return {
    ok: true,
    manifest: { ...manifest, exports: [...manifest.exports, preset] },
  };
}

/**
 * What a selection exports, in words: the titles of the sections and
 * scribbles it names, in its own order. `title` gives a scribble's title.
 */
export function describeSelection(
  manifest: Pick<Manifest, 'sections'>,
  select: readonly string[],
  title: (nodeId: string) => string | undefined,
): string {
  if (select.length === 0) {
    return 'Nothing selected';
  }
  const names = select.map((id) => {
    const section = manifest.sections.find((candidate) => candidate.id === id);
    if (section) {
      return section.title;
    }
    if (findNode(manifest.sections, id)) {
      return title(id) ?? id;
    }
    return `'${id}' (not in the outline)`;
  });
  const shown = names.length > 3 ? names.slice(0, 2) : names;
  const rest = names.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.join(', ');
}

/** The formats Save as Preset offers to make with pandoc. */
export const PANDOC_FORMATS = [
  { id: 'docx', label: 'Word document' },
  { id: 'epub', label: 'EPUB e-book' },
  {
    id: 'pdf',
    label: 'PDF',
    detail: 'Needs a LaTeX installation such as TeX Live',
  },
] as const;

export type PandocFormat = (typeof PANDOC_FORMATS)[number]['id'];

/**
 * Where pandoc writes a format: next to the exported markdown, with the
 * format's extension (`exports/manuscript.md` gives `exports/manuscript.docx`).
 */
export function formatOutput(output: string, format: PandocFormat): string {
  const slash = output.lastIndexOf('/');
  const dot = output.lastIndexOf('.');
  const stem = dot > slash + 1 ? output.slice(0, dot) : output;
  return `${stem}.${format}`;
}

/** A preset's `pandoc` step that makes `format` from its markdown. */
export function formatStep(
  output: string,
  format: PandocFormat,
): { args: string[] } {
  return { args: ['-o', formatOutput(output, format)] };
}

/**
 * The format of a pandoc step that `formatStep` made for `output` (as Save
 * as Preset does), or undefined for any other step. Scribbler runs such a
 * step to a temporary file and moves the result into place.
 */
export function builtInFormat(
  output: string,
  args: readonly string[],
): PandocFormat | undefined {
  if (args.length !== 2 || args[0] !== '-o') {
    return undefined;
  }
  return PANDOC_FORMATS.find(
    (format) => formatOutput(output, format.id) === args[1],
  )?.id;
}

/**
 * The file a preset writes outside the exports folder: its markdown, else
 * what its pandoc step names with `-o`. Undefined when it writes none there.
 */
export function outsideExports(
  preset: Pick<ExportPreset, 'output' | 'pandoc'>,
): string | undefined {
  return [preset.output, ...pandocOutputs(preset.pandoc?.args ?? [])].find(
    (path) => !inExports(normalizeOutput(path) ?? ''),
  );
}

/**
 * The presets with every output outside the exports folder moved into it:
 * `build/novel.md` becomes `exports/novel.md`, in `output` and in what the
 * pandoc step names with `-o`. Where that would give two files one path
 * (`build/novel.md` and `out/novel.md`), the old folder stays in all of
 * them: `exports/build/novel.md`. A path Scribbler never writes to (a
 * hidden folder) stays as it is, and so does refusing it.
 */
export function movePresetsToExports(
  presets: readonly ExportPreset[],
): ExportPreset[] {
  const paths = presets.flatMap((preset) => [
    preset.output,
    ...pandocOutputs(preset.pandoc?.args ?? []),
  ]);
  const sources = new Map<string, string>();
  const collide = paths.some((path) => {
    const source = (normalizeOutput(path) ?? path).toLowerCase();
    const target = movedPath(path, false).toLowerCase();
    const known = sources.get(target);
    sources.set(target, source);
    return known !== undefined && known !== source;
  });
  const move = (path: string) => movedPath(path, collide);
  return presets.map((preset) => {
    const moved: ExportPreset = { ...preset, output: move(preset.output) };
    if (preset.pandoc) {
      const outputs = new Set(pandocOutputs(preset.pandoc.args));
      moved.pandoc = {
        args: preset.pandoc.args.map((arg) => {
          const path = [...outputs].find(
            (output) =>
              arg === output || (arg.startsWith('-') && arg.endsWith(output)),
          );
          return path === undefined
            ? arg
            : arg.slice(0, arg.length - path.length) + move(path);
        }),
      };
    }
    return moved;
  });
}

function movedPath(path: string, keepFolder: boolean): string {
  const normalized = normalizeOutput(path);
  if (normalized !== undefined && inExports(normalized)) {
    return path;
  }
  const segments = (normalized ?? path.replace(/\\/g, '/')).split('/');
  if (segments.some((segment) => /^\.[^.]/.test(segment))) {
    return path;
  }
  // Outside the project only the file's name says something.
  const kept =
    normalized === undefined
      ? segments.slice(-1)
      : segments.length > 1 && !keepFolder
        ? segments.slice(1)
        : segments;
  return [EXPORTS_FOLDER, ...kept].join('/');
}
