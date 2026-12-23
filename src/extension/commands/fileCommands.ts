import * as vscode from 'vscode';
import { newId } from '../../core/ids';
import { unwrapNode } from '../../core/outlineFiles';
import { freeFileName } from '../../core/slug';
import {
  collectIds,
  findNode,
  findSection,
  insertNodes,
  sectionFiles,
  updateNode,
} from '../../core/tree';
import { baseName, isInside, isInsideOnDisk, readForCopy } from '../fsUtil';
import { showInfo, showStatus, UserError } from '../notify';
import type {
  ScribbleElement,
  UnlistedFileElement,
} from '../outline/outlineProvider';
import {
  applyEdit,
  applyEditWithMoves,
  type EditPlan,
} from '../project/transaction';
import { registerCommand, type Services } from '../services';

export function registerFileCommands(services: Services): void {
  registerCommand(services, 'scribbler.addToOutline', (arg, args) =>
    addToOutline(services, arg, args),
  );
  registerCommand(services, 'scribbler.locateFile', (arg) =>
    locateFile(services, arg),
  );
  registerCommand(services, 'scribbler.removeFromOutline', (arg, args) =>
    removeFromOutline(services, arg, args),
  );
}

/** Lists unlisted files at the end of their section, as they are. */
async function addToOutline(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const files = services.outline
    .targets(arg, args)
    .filter(
      (element): element is UnlistedFileElement =>
        element.kind === 'unlistedFile',
    );
  const [first] = files;
  const project = first && services.outline.provider.project(first);
  if (!first || !project) {
    throw new UserError('Select an unlisted file in the outline first.');
  }
  let added = 0;
  await project.run(() =>
    applyEdit(services.manager, project, (state) => {
      let sections = state.manifest.sections;
      for (const file of files) {
        const section = findSection(sections, file.sectionId);
        const listed = section && sectionFiles(section);
        if (
          !section ||
          !listed ||
          [...listed].some(
            (name) => name.toLowerCase() === file.fileName.toLowerCase(),
          ) ||
          !state.files(section.id).has(file.fileName)
        ) {
          continue;
        }
        const result = insertNodes(
          sections,
          [{ id: newId(collectIds(sections)), file: file.fileName }],
          { sectionId: section.id, parentId: null, index: Infinity },
        );
        if (result.ok) {
          sections = result.sections;
          added++;
        }
      }
      return added > 0
        ? { manifest: { ...state.manifest, sections } }
        : undefined;
    }),
  );
  if (added > 1) {
    showStatus(`Added ${added} files to the outline`);
  }
}

/** Points a scribble with a missing file at a file the user picks. */
async function locateFile(services: Services, arg: unknown): Promise<void> {
  const [element] = services.outline
    .targets(arg)
    .filter(
      (candidate): candidate is ScribbleElement =>
        candidate.kind === 'scribble',
    );
  const project = element && services.outline.provider.project(element);
  const scribble = element && project?.scribbles.get(element.nodeId);
  const section = scribble && project?.section(scribble.sectionId);
  if (!element || !project || !scribble || !section) {
    throw new UserError(
      'Select the scribble whose file is missing in the outline.',
    );
  }
  const picked = await services.prompter.pickFile({
    title: `Locate the file of '${scribble.title}'`,
    openLabel: 'Use This File',
    canSelectMany: false,
    defaultUri: project.sectionUri(section),
    filters: { Markdown: ['md', 'markdown'] },
  });
  if (!picked) {
    return;
  }
  if (baseName(picked).startsWith('.')) {
    throw new UserError(
      `${baseName(picked)} is hidden (its name starts with a dot), and Scribbler can't list it in the outline. Rename it first.`,
    );
  }
  const other = project.findByUri(picked);
  if (other && other.id !== element.nodeId) {
    throw new UserError(
      `${baseName(picked)} already belongs to another scribble, '${other.title}'.`,
    );
  }
  // Files from outside the project are copied in, so read them up front.
  const copy = (await isInsideOnDisk(picked, project.folder.uri))
    ? undefined
    : await readForCopy(picked);

  await project.run(async () => {
    const { moves } = await applyEditWithMoves(
      services.manager,
      project,
      (state) => {
        const location = findNode(state.manifest.sections, element.nodeId);
        const current =
          location && findSection(state.manifest.sections, location.sectionId);
        if (!location || !current) {
          return undefined;
        }
        const folder = project.sectionUri(current);
        const parent = vscode.Uri.joinPath(picked, '..');
        const inFolder = isInside(parent, folder) && isInside(folder, parent);
        let fileName = baseName(picked);
        const plan: EditPlan = { manifest: state.manifest };
        if (!inFolder) {
          const taken = new Set([
            ...sectionFiles(current),
            ...state.files(current.id),
          ]);
          taken.delete(location.node.file);
          fileName = freeFileName(fileName, taken);
          const to = vscode.Uri.joinPath(folder, fileName);
          if (copy === undefined) {
            plan.moves = [{ from: picked, to }];
          } else {
            plan.creates = [{ uri: to, content: copy }];
          }
          plan.folders = [folder];
        }
        plan.manifest = {
          ...state.manifest,
          sections: updateNode(
            state.manifest.sections,
            element.nodeId,
            (node) => ({
              ...node,
              file: fileName,
            }),
          ),
        };
        return plan;
      },
    );
    // The file's relative links were written for the folder it was in.
    await services.links.update(project, { moves });
  });
}

/**
 * Takes scribbles whose file is missing out of the outline. Their children
 * keep their place, moved up one level.
 */
async function removeFromOutline(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const elements = services.outline.scribbleTargets(arg, args);
  const [first] = elements;
  const project = first && services.outline.provider.project(first);
  if (!first || !project) {
    throw new UserError('Select the scribble to remove in the outline.');
  }
  const ids = [
    ...new Set(
      elements
        .filter((element) => element.projectKey === project.key)
        .map((element) => element.nodeId),
    ),
  ];
  const present = ids.filter((id) => project.scribbles.get(id)?.exists);
  if (present.length > 0) {
    throw new UserError(
      'Only scribbles whose file is missing can be removed from the project. Use Move to Trash for the others.',
    );
  }
  const title = project.scribbles.get(ids[0] ?? '')?.title ?? ids[0];
  const changed = await project.run(() =>
    applyEdit(services.manager, project, (state) => {
      let sections = state.manifest.sections;
      for (const id of ids) {
        sections = unwrapNode(sections, id);
      }
      return sections === state.manifest.sections
        ? undefined
        : { manifest: { ...state.manifest, sections } };
    }),
  );
  if (changed) {
    showInfo(
      ids.length === 1
        ? `Removed '${title}' from the project. If its file turns up again, it shows under Unlisted files.`
        : `Removed ${ids.length} scribbles from the project. If their files turn up again, they show under Unlisted files.`,
    );
  }
}
