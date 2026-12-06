/**
 * Export presets: the compile options a preset asks for, what it selects in
 * words, and adding a preset to the manifest (Save as Preset).
 */
import type { CompileOptions } from './compile';
import type { ExportPreset, Manifest } from './manifest/types';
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
  if (options.metadata !== undefined) {
    preset.metadata = { ...options.metadata };
  }
  return preset;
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
