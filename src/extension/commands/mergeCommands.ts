import * as vscode from 'vscode';
import { splitFrontMatter } from '../../core/frontmatter';
import type { Manifest } from '../../core/manifest';
import { quotedNames } from '../../core/linkReport';
import { rebaseFileText } from '../../core/links';
import { deriveTitle } from '../../core/markdown';
import { mergeNodes, mergeTexts } from '../../core/merge';
import { findNode, findSection, flatten, trashSection } from '../../core/tree';
import { readTextToRewrite } from '../fsUtil';
import { saveAction, showWarning, UserError } from '../notify';
import type { ScribbleElement } from '../outline/outlineProvider';
import type { Project } from '../project/project';
import { applyEdit, type FileMove, movesFor } from '../project/transaction';
import { hashFile } from '../project/undo';
import { registerCommand, type Services } from '../services';
import { offerUndo, plural, saveFirst, selectQuietly } from './structure';

export function registerMergeCommands(services: Services): void {
  registerCommand(services, 'scribbler.mergeScribbles', (arg, args) =>
    mergeScribbles(services, arg, args),
  );
}

type LoadedProject = Project & { manifest: Manifest };

/**
 * The scribbles to merge, in outline order, or a UserError that says why
 * the selection cannot be merged.
 */
function mergeSelection(
  services: Services,
  arg: unknown,
  args: unknown,
): { project: LoadedProject; ids: string[] } {
  // From the palette, only a selection the user can see counts.
  const elements =
    arg === undefined
      ? [...services.outline.visibleSelection]
      : services.outline.targets(arg, args);
  if (
    elements.length === 0 &&
    arg === undefined &&
    !services.outline.treeView.visible
  ) {
    throw new UserError(
      'The Outline is closed. Open it and select the scribbles to merge there.',
    );
  }
  if (elements.some((element) => element.kind === 'unlistedFile')) {
    throw new UserError(
      'Unlisted files cannot be merged. Add them to the outline first.',
    );
  }
  const scribbles = elements.filter(
    (element): element is ScribbleElement => element.kind === 'scribble',
  );
  if (scribbles.length !== elements.length || scribbles.length < 2) {
    throw new UserError(
      'Select two or more scribbles in the outline to merge.',
    );
  }
  if (new Set(scribbles.map((element) => element.projectKey)).size > 1) {
    throw new UserError(
      'These scribbles belong to different projects. Select scribbles of one project to merge.',
    );
  }
  const project = services.outline.provider.project(
    scribbles[0] as ScribbleElement,
  );
  if (!project?.manifest) {
    throw new UserError(
      'Select two or more scribbles in the outline to merge.',
    );
  }
  for (const { nodeId } of scribbles) {
    const scribble = project.scribbles.get(nodeId);
    const location = project.locate(nodeId);
    if (!scribble || !location) {
      throw new UserError(
        'A selected scribble is no longer in the outline. Select the scribbles to merge again.',
      );
    }
    if (project.section(location.sectionId)?.kind === 'trash') {
      throw new UserError(
        `'${scribble.title}' is in the Trash. Scribbles in the Trash cannot be merged; restore it first.`,
      );
    }
    if (!scribble.exists) {
      throw new UserError(
        `The file ${scribble.fileName} is missing, so it cannot be merged. Locate the file first.`,
      );
    }
  }
  const order = new Map(
    flatten(project.manifest.sections).map((location, i) => [
      location.node.id,
      i,
    ]),
  );
  const ids = [...new Set(scribbles.map((element) => element.nodeId))].sort(
    (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
  );
  return { project: project as LoadedProject, ids };
}

async function mergeScribbles(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const { project, ids } = mergeSelection(services, arg, args);
  const [targetId, ...otherIds] = ids as [string, ...string[]];
  const targetTitle = project.scribbles.get(targetId)?.title ?? '';
  const choice = await services.prompter.pick(
    [
      { id: 'keep', label: 'Keep titles as headings' },
      { id: 'discard', label: 'Discard titles' },
    ],
    {
      title: `Merge ${plural(otherIds.length)} into '${targetTitle}'`,
      placeHolder: 'What happens to the titles of the merged scribbles?',
    },
  );
  if (!choice) {
    return;
  }
  const keepTitles = choice.id === 'keep';
  await saveFirst(ids.flatMap((id) => project.scribbles.get(id)?.uri ?? []));
  // Saving can rename files to match new titles: wait for that.
  await project.run(() => Promise.resolve());
  const savedTitle = project.scribbles.get(targetId)?.title ?? targetTitle;
  const mergedTitles = otherIds.map((id) => ({
    id,
    title: project.scribbles.get(id)?.title ?? '',
  }));

  let snapshotId: number | undefined;
  let appliedMoves: FileMove[] = [];
  /** Links in merged text from another folder that stayed as written. */
  let unlocated: { title: string; count: number }[] = [];
  await project.run(() =>
    applyEdit(services.manager, project, async (state) => {
      const { sections, titleMode } = state.manifest;
      const locate = (id: string) => {
        const location = findNode(sections, id);
        const section = location && findSection(sections, location.sectionId);
        if (!location || !section || section.kind === 'trash') {
          throw new UserError(
            'The outline changed in the meantime. Select the scribbles to merge again; Scribbler changed nothing.',
          );
        }
        return {
          file: location.node.file,
          uri: project.fileUri(section, location.node.file),
        };
      };
      const target = locate(targetId);
      const { text, bom } = await readTextToRewrite(target.uri);
      const others = [];
      const lost: typeof unlocated = [];
      for (const id of otherIds) {
        const other = locate(id);
        const dirty = vscode.workspace.textDocuments.some(
          (document) =>
            document.isDirty &&
            document.uri.toString() === other.uri.toString(),
        );
        if (dirty) {
          const title = project.scribbles.get(id)?.title ?? other.file;
          throw new UserError(
            `'${title}' has unsaved changes. Save it, then merge again; Scribbler changed nothing.`,
            [saveAction([other.uri])],
          );
        }
        const read = await readTextToRewrite(other.uri);
        // Text from another folder keeps its relative links working.
        const rebased = rebaseFileText(
          read.text,
          other.uri.path,
          target.uri.path,
          {
            foldCase:
              process.platform === 'win32' || process.platform === 'darwin',
          },
        );
        const { body, data } = splitFrontMatter(rebased.text);
        const title = deriveTitle({
          titleMode,
          body,
          data,
          fileName: other.file,
        });
        others.push({ text: rebased.text, name: other.file, title });
        if (rebased.unlocated > 0) {
          lost.push({ title, count: rebased.unlocated });
        }
      }
      const merged = mergeTexts(text, others, { keepTitles, titleMode });
      if (!merged.ok) {
        throw new UserError(merged.message);
      }
      const tree = mergeNodes(sections, targetId, otherIds, {
        extraTaken: (id) => state.files(id),
      });
      if (!tree.ok) {
        throw new UserError(tree.error);
      }
      const moves: (FileMove & { hash: string | undefined })[] = [];
      for (const move of movesFor(project, tree.sections, tree.changes)) {
        moves.push({ ...move, hash: await hashFile(move.from) });
      }
      const rewrites = [
        { uri: target.uri, before: bom + text, after: bom + merged.text },
      ];
      const trash = trashSection(tree.sections);
      const home = findSection(
        tree.sections,
        findNode(tree.sections, targetId)?.sectionId ?? '',
      );
      return {
        manifest: { ...state.manifest, sections: tree.sections },
        folders: [trash, home].flatMap((section) =>
          section ? [project.sectionUri(section)] : [],
        ),
        rewrites,
        moves,
        onApplied: (manifest) => {
          appliedMoves = moves;
          unlocated = lost;
          snapshotId = services.undo.record(project, {
            kind: 'merge',
            title: savedTitle,
            nodeId: targetId,
            manifest,
            rewrites,
            creates: [],
            moves,
          });
        },
      };
    }),
  );
  if (snapshotId !== undefined) {
    // Links to the merged scribbles lead to the one they were merged into;
    // relative links follow the files the merge moved.
    await project.run(async () => {
      const links = await services.links.update(project, {
        titles: mergedTitles.map((from) => ({
          from,
          to: { id: targetId, title: savedTitle },
        })),
        moves: appliedMoves,
      });
      await services.undo.refresh(project, snapshotId, links);
    });
    offerUndo(
      project,
      snapshotId,
      `Merged ${plural(otherIds.length)} into '${savedTitle}'`,
    );
    const count = unlocated.reduce((sum, item) => sum + item.count, 0);
    if (count > 0) {
      showWarning(
        `${count === 1 ? '1 link' : `${count} links`} in the text merged from ${quotedNames(unlocated.map((item) => item.title))} could not be told apart (in a table, split over lines, or the same link also in code), so ${count === 1 ? 'it was' : 'they were'} left as written: check ${count === 1 ? 'it' : 'them'}.`,
      );
    }
    await selectQuietly(services, project, targetId);
  }
}
