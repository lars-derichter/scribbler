/**
 * Section edits on the manifest's `Section[]`. Like the tree operations they
 * never mutate their input and return it unchanged when nothing changes. The
 * trash section cannot be renamed, moved or removed.
 */
import { EXPORTS_FOLDER } from './exportPaths';
import type { Section } from './manifest/types';
import { slugify, uniqueFileName } from './slug';
import { collectIds } from './tree';

export type SectionResult =
  { ok: true; sections: Section[] } | { ok: false; error: string };

/**
 * Adds an empty section before the trash (or at the end without one). Its
 * id and folder are slugs of the title, made unique: the id among all ids,
 * the folder among the sections' folders, `takenFolders` (the folders on
 * disk) and the exports folder, ignoring case.
 */
export function addSection(
  sections: readonly Section[],
  title: string,
  takenFolders: ReadonlySet<string> = new Set(),
): { sections: Section[]; section: Section } {
  const clean = title.replace(/\s+/g, ' ').trim() || 'Untitled';
  const slug = slugify(clean);
  const ids = collectIds(sections);
  let id = slug;
  for (let n = 2; ids.has(id); n++) {
    id = `${slug}-${n}`;
  }
  const folders = new Set([
    ...sections.map((section) => section.folder),
    ...takenFolders,
    EXPORTS_FOLDER,
  ]);
  const folder = uniqueFileName(slug, folders, '');
  const section: Section = { id, title: clean, folder, children: [] };
  const trash = sections.findIndex((candidate) => candidate.kind === 'trash');
  const copy = structuredClone([...sections]);
  copy.splice(trash < 0 ? copy.length : trash, 0, section);
  return { sections: copy, section };
}

/** Changes a section's title; its id and folder stay. */
export function renameSection(
  sections: readonly Section[],
  id: string,
  title: string,
): SectionResult {
  const clean = title.replace(/\s+/g, ' ').trim();
  const section = sections.find((candidate) => candidate.id === id);
  if (!section) {
    return { ok: false, error: `Unknown section '${id}'` };
  }
  if (section.kind === 'trash') {
    return { ok: false, error: 'The Trash cannot be renamed.' };
  }
  if (clean === '') {
    return { ok: false, error: 'A section needs a title.' };
  }
  if (clean === section.title) {
    return { ok: true, sections: sections as Section[] };
  }
  return {
    ok: true,
    sections: sections.map((candidate) =>
      candidate.id === id
        ? { ...structuredClone(candidate), title: clean }
        : structuredClone(candidate),
    ),
  };
}

/**
 * Removes an empty section. The trash and the last section besides it stay,
 * so there is always a place for scribbles and for deleted ones.
 */
export function removeSection(
  sections: readonly Section[],
  id: string,
): SectionResult {
  const section = sections.find((candidate) => candidate.id === id);
  if (!section) {
    return { ok: false, error: `Unknown section '${id}'` };
  }
  if (section.kind === 'trash') {
    return { ok: false, error: 'The Trash cannot be deleted.' };
  }
  if (section.children.length > 0) {
    return {
      ok: false,
      error: `${section.title} still holds scribbles. Move them to another section or to the Trash first.`,
    };
  }
  const live = sections.filter((candidate) => candidate.kind !== 'trash');
  if (live.length <= 1) {
    return {
      ok: false,
      error: 'A project needs at least one section besides the Trash.',
    };
  }
  return {
    ok: true,
    sections: structuredClone(
      sections.filter((candidate) => candidate !== section),
    ),
  };
}

/**
 * Swaps a section with its neighbour above (-1) or below (1). The trash
 * stays where it is: it neither moves nor gets swapped.
 */
export function moveSection(
  sections: readonly Section[],
  id: string,
  direction: -1 | 1,
): Section[] {
  const index = sections.findIndex((candidate) => candidate.id === id);
  const other = index + direction;
  const section = sections[index];
  const neighbour = sections[other];
  if (
    !section ||
    !neighbour ||
    section.kind === 'trash' ||
    neighbour.kind === 'trash'
  ) {
    return sections as Section[];
  }
  const copy = structuredClone([...sections]);
  [copy[index], copy[other]] = [copy[other] as Section, copy[index] as Section];
  return copy;
}
