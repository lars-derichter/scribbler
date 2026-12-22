import * as vscode from 'vscode';
import type { Manifest, Section } from '../../core/manifest';
import {
  addSection,
  moveSection,
  removeSection,
  renameSection,
} from '../../core/sections';
import { isMarkdownName } from '../../core/util';
import { countedSections, withSectionCounted } from '../../core/words';
import { checkWrite, listFiles } from '../fsUtil';
import { showStatus, UserError } from '../notify';
import type { SectionElement } from '../outline/outlineProvider';
import type { Project } from '../project/project';
import { applyEdit } from '../project/transaction';
import { pickProject, registerCommand, type Services } from '../services';

export function registerSectionCommands(services: Services): void {
  registerCommand(services, 'scribbler.addSection', (arg) =>
    addSectionCommand(services, arg),
  );
  registerCommand(services, 'scribbler.renameSection', (arg) =>
    renameSectionCommand(services, arg),
  );
  registerCommand(services, 'scribbler.deleteSection', (arg) =>
    deleteSectionCommand(services, arg),
  );
  registerCommand(services, 'scribbler.moveSectionUp', (arg) =>
    moveSectionCommand(services, arg, -1),
  );
  registerCommand(services, 'scribbler.moveSectionDown', (arg) =>
    moveSectionCommand(services, arg, 1),
  );
  registerCommand(services, 'scribbler.addSectionToWordCount', (arg) =>
    wordCountCommand(services, arg, true),
  );
  registerCommand(services, 'scribbler.removeSectionFromWordCount', (arg) =>
    wordCountCommand(services, arg, false),
  );
}

/** The section a command acts on: its argument or the selected section. */
function targetSection(
  services: Services,
  arg: unknown,
): { project: Project; section: Section } {
  const element = services.outline
    .targets(arg)
    .find(
      (candidate): candidate is SectionElement => candidate.kind === 'section',
    );
  const project = element && services.outline.provider.project(element);
  const section = element && project?.section(element.sectionId);
  if (!project || !section) {
    throw new UserError('Select a section in the outline first.');
  }
  return { project, section };
}

function sectionsEdit(
  services: Services,
  project: Project,
  edit: (manifest: Manifest) => Section[] | undefined,
): Promise<boolean> {
  return project.run(() =>
    applyEdit(services.manager, project, (state) => {
      const sections = edit(state.manifest);
      return sections && sections !== state.manifest.sections
        ? { manifest: { ...state.manifest, sections } }
        : undefined;
    }),
  );
}

async function addSectionCommand(
  services: Services,
  arg: unknown,
): Promise<void> {
  const [element] = services.outline.targets(arg);
  const project = await pickProject(services, element);
  if (!project?.manifest) {
    throw new UserError('There is no Scribbler project in this workspace.');
  }
  const title = await services.prompter.input({
    title: 'Add Section',
    prompt: 'Title of the new section; its folder is named after it',
    placeHolder: 'Research',
    validateInput: (value) =>
      value.trim() === '' ? 'Enter a title for the section.' : undefined,
  });
  if (title === undefined) {
    return;
  }
  const onDisk = await vscode.workspace.fs.readDirectory(project.folder.uri);
  const folders = new Set(
    onDisk
      .filter(([, type]) => type & vscode.FileType.Directory)
      .map(([name]) => name),
  );
  await project.run(() =>
    applyEdit(services.manager, project, (state) => {
      const { sections, section } = addSection(
        state.manifest.sections,
        title,
        folders,
      );
      return {
        manifest: { ...state.manifest, sections },
        folders: [project.sectionUri(section)],
      };
    }),
  );
}

async function renameSectionCommand(
  services: Services,
  arg: unknown,
): Promise<void> {
  const { project, section } = targetSection(services, arg);
  if (section.kind === 'trash') {
    throw new UserError('The Trash cannot be renamed.');
  }
  const title = await services.prompter.input({
    title: 'Rename Section',
    prompt: `New title of the section (its folder stays ${section.folder}/)`,
    value: section.title,
    validateInput: (value) =>
      value.trim() === '' ? 'Enter a title for the section.' : undefined,
  });
  if (title === undefined) {
    return;
  }
  await sectionsEdit(services, project, (manifest) => {
    const result = renameSection(manifest.sections, section.id, title);
    if (!result.ok) {
      throw new UserError(result.error);
    }
    return result.sections;
  });
}

async function deleteSectionCommand(
  services: Services,
  arg: unknown,
): Promise<void> {
  const { project, section } = targetSection(services, arg);
  const folder = project.sectionUri(section);
  await project.run(async () => {
    let empty = false;
    const removed = await applyEdit(
      services.manager,
      project,
      async (state) => {
        const result = removeSection(state.manifest.sections, section.id);
        if (!result.ok) {
          throw new UserError(result.error);
        }
        const files = await listFiles(folder);
        if (files.some(isMarkdownName)) {
          throw new UserError(
            `The folder ${section.folder}/ still holds markdown files that are not in the outline. Add them to the outline or move them away first.`,
          );
        }
        // Only an empty folder goes; a folder with other files stays on
        // disk. The same check as every write, before scribbler.yaml
        // changes: links on the way must not lead the delete out of the
        // project or into a hidden folder.
        empty = await isEmptyFolder(folder);
        if (empty) {
          const checked = await checkWrite(
            folder,
            project.folder.uri,
            'replace',
          );
          if (!checked.ok) {
            throw new UserError(
              `Scribbler won't delete the section '${section.title}': its folder ${section.folder}/ ${checked.reason.replace(/^it /, '')}. The section stays.`,
              [],
              'error',
            );
          }
        }
        const { inWordCount } = state.manifest;
        return {
          manifest: {
            ...state.manifest,
            sections: result.sections,
            // A deleted section leaves no stale id in the word count.
            ...(inWordCount && {
              inWordCount: inWordCount.filter((id) => id !== section.id),
            }),
          },
        };
      },
    );
    if (!removed || !empty) {
      return;
    }
    await vscode.workspace.fs
      .delete(folder, { recursive: false })
      .then(undefined, () => undefined);
  });
}

async function moveSectionCommand(
  services: Services,
  arg: unknown,
  direction: -1 | 1,
): Promise<void> {
  const { project, section } = targetSection(services, arg);
  if (section.kind === 'trash') {
    throw new UserError('The Trash stays at its place in the outline.');
  }
  await sectionsEdit(services, project, (manifest) =>
    moveSection(manifest.sections, section.id, direction),
  );
}

/** True when `folder` is a folder with nothing in it. */
async function isEmptyFolder(folder: vscode.Uri): Promise<boolean> {
  const entries = await vscode.workspace.fs
    .readDirectory(folder)
    .then(undefined, () => undefined);
  return entries?.length === 0;
}

/**
 * Add Section to Word Count (`counted`) and Remove Section from Word
 * Count: changes `inWordCount` for the targeted section. Without one, from
 * the palette, it asks which section.
 */
async function wordCountCommand(
  services: Services,
  arg: unknown,
  counted: boolean,
): Promise<void> {
  const title = counted
    ? 'Add Section to Word Count'
    : 'Remove Section from Word Count';
  const [element] = services.outline.targets(arg);
  let project: Project | undefined;
  let section: Section | undefined;
  if (element?.kind === 'section') {
    ({ project, section } = targetSection(services, element));
  } else {
    project = await pickProject(services, element);
    const manifest = project?.manifest;
    if (!project || !manifest) {
      throw new UserError('There is no Scribbler project in this workspace.');
    }
    const ids = new Set(countedSections(manifest).map(({ id }) => id));
    const candidates = manifest.sections.filter(
      (candidate) =>
        candidate.kind !== 'trash' && ids.has(candidate.id) !== counted,
    );
    if (candidates.length === 0) {
      throw new UserError(
        counted
          ? 'Every section is in the word count already.'
          : 'No section is in the word count.',
      );
    }
    const choice = await services.prompter.pick(
      candidates.map((candidate) => ({
        id: candidate.id,
        label: candidate.title,
        description: `${candidate.folder}/`,
      })),
      {
        title,
        placeHolder: counted
          ? 'Section whose words count toward the project'
          : 'Section whose words no longer count toward the project',
      },
    );
    section = choice && project.section(choice.id);
    if (!section) {
      return;
    }
  }
  if (section.kind === 'trash') {
    throw new UserError('The words in the Trash never count.');
  }
  const { id } = section;
  const changed = await project.run(() =>
    applyEdit(services.manager, project, (state) => {
      const inWordCount = withSectionCounted(state.manifest, id, counted);
      return inWordCount && { manifest: { ...state.manifest, inWordCount } };
    }),
  );
  if (changed) {
    showStatus(
      counted
        ? `Added '${section.title}' to the word count`
        : `Removed '${section.title}' from the word count`,
    );
  }
}
