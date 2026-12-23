import * as vscode from 'vscode';
import { type DropTarget, dropInsertTarget, planDrop } from '../../core/drop';
import { newId } from '../../core/ids';
import type { ScribbleNode, Section } from '../../core/manifest';
import { defaultSection } from '../../core/project';
import { freeFileName } from '../../core/slug';
import { isMarkdownName } from '../../core/util';
import {
  collectIds,
  findSection,
  insertNodes,
  moveNodes,
  sectionFiles,
  trashNodes,
  walk,
} from '../../core/tree';
import { baseName, fileKey, isInsideOnDisk, readForCopy } from '../fsUtil';
import { sameFile } from '../openDocuments';
import { guard, showWarning, UserError } from '../notify';
import type { LinkUpkeep } from '../links/linkUpkeep';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import {
  applyEditWithMoves,
  type EditPlan,
  type FileMove,
  movesFor,
} from '../project/transaction';
import type { OutlineElement, ScribbleElement } from './outlineProvider';

export const OUTLINE_MIME = 'application/vnd.code.tree.scribbler.outline';
const URI_LIST = 'text/uri-list';

/**
 * Drag and drop in the outline: scribbles within a project, and markdown
 * files from the Explorer or the desktop.
 */
export class OutlineDragAndDrop implements vscode.TreeDragAndDropController<OutlineElement> {
  readonly dropMimeTypes = [OUTLINE_MIME, URI_LIST];
  readonly dragMimeTypes = [URI_LIST];

  constructor(
    private readonly manager: ProjectManager,
    private readonly links: LinkUpkeep,
    private readonly rethrow: boolean,
  ) {}

  handleDrag(
    source: readonly OutlineElement[],
    dataTransfer: vscode.DataTransfer,
  ): void {
    const scribbles = source.filter(
      (element): element is ScribbleElement => element.kind === 'scribble',
    );
    if (scribbles.length === 0) {
      return;
    }
    dataTransfer.set(OUTLINE_MIME, new vscode.DataTransferItem(scribbles));
    // Lets scribbles be dropped into an editor area to open them.
    const uris = scribbles.flatMap((element) => {
      const scribble = this.manager
        .get(element.projectKey)
        ?.scribbles.get(element.nodeId);
      return scribble?.exists ? [scribble.uri.toString()] : [];
    });
    if (uris.length > 0) {
      dataTransfer.set(
        URI_LIST,
        new vscode.DataTransferItem(uris.join('\r\n')),
      );
    }
  }

  async handleDrop(
    target: OutlineElement | undefined,
    dataTransfer: vscode.DataTransfer,
  ): Promise<void> {
    await guard(this.rethrow, async () => {
      const project = target && this.manager.get(target.projectKey);
      const dropTarget = project && this.dropTarget(project, target);
      if (!project || !dropTarget) {
        return;
      }
      const own = dataTransfer.get(OUTLINE_MIME);
      if (own) {
        await this.dropScribbles(
          project,
          dropTarget,
          own.value as ScribbleElement[],
        );
        return;
      }
      const list = await dataTransfer.get(URI_LIST)?.asString();
      if (list) {
        await this.dropFiles(project, dropTarget, parseUriList(list));
      }
    });
  }

  private dropTarget(
    project: Project,
    element: OutlineElement,
  ): DropTarget | undefined {
    switch (element.kind) {
      case 'scribble':
        return { kind: 'scribble', id: element.nodeId };
      case 'section':
        return { kind: 'section', id: element.sectionId };
      case 'project': {
        const section =
          project.manifest && defaultSection(project.manifest.sections);
        return section ? { kind: 'section', id: section.id } : undefined;
      }
      default:
        return undefined;
    }
  }

  private async dropScribbles(
    project: Project,
    target: DropTarget,
    elements: readonly ScribbleElement[],
  ): Promise<void> {
    if (elements.some((element) => element.projectKey !== project.key)) {
      throw new UserError(
        'Scribbles can only be moved within their own project. Copy the files in the Explorer instead.',
      );
    }
    const ids = elements.map((element) => element.nodeId);
    await project.run(async () => {
      const { moves } = await applyEditWithMoves(
        this.manager,
        project,
        (state) => {
          const { sections } = state.manifest;
          const plan = planDrop(sections, ids, target);
          if (plan.kind === 'none') {
            return undefined;
          }
          const options = { extraTaken: (id: string) => state.files(id) };
          const result =
            plan.kind === 'trash'
              ? trashNodes(sections, plan.ids, options)
              : moveNodes(sections, plan.ids, plan.target, options);
          if (!result.ok) {
            throw new UserError(result.error);
          }
          return {
            manifest: { ...state.manifest, sections: result.sections },
            folders: result.changes.flatMap((change) => {
              const section = findSection(result.sections, change.to);
              return section ? [project.sectionUri(section)] : [];
            }),
            moves: movesFor(project, result.sections, result.changes),
          };
        },
      );
      await this.links.update(project, { moves });
    });
  }

  /**
   * Adds markdown files at the drop target. Files of this project that the
   * outline lists move like dragged scribbles; other files inside the
   * project move into the section's folder; files from elsewhere are copied.
   */
  private async dropFiles(
    project: Project,
    target: DropTarget,
    uris: readonly vscode.Uri[],
  ): Promise<void> {
    const nameOf = (uri: vscode.Uri) => uri.path.split('/').pop() ?? '';
    const markdownFiles = uris.filter((uri) => isMarkdownName(nameOf(uri)));
    // A hidden name can't be listed in the manifest.
    const hidden = markdownFiles.filter((uri) => nameOf(uri).startsWith('.'));
    const markdown = dedupe(
      markdownFiles.filter((uri) => !nameOf(uri).startsWith('.')),
    );
    if (markdown.length === 0) {
      throw new UserError(
        hidden.length > 0
          ? "A file whose name starts with a dot is hidden, and Scribbler can't add it to the outline."
          : 'Only markdown (.md or .markdown) files can be added to the outline.',
      );
    }
    // Read files from outside the project before touching anything.
    const copies = new Map<string, Uint8Array>();
    for (const uri of markdown) {
      if (!(await isInsideOnDisk(uri, project.folder.uri))) {
        copies.set(uri.toString(), await readForCopy(uri));
      }
    }

    await project.run(async () => {
      const { moves } = await applyEditWithMoves(
        this.manager,
        project,
        (state) => {
          let sections = state.manifest.sections;
          // Which files the outline lists, decided on the fresh manifest.
          const nodeByUri = new Map<string, string>();
          walk(sections, ({ node, sectionId }) => {
            const section = findSection(sections, sectionId);
            if (section) {
              nodeByUri.set(
                fileKey(project.fileUri(section, node.file)),
                node.id,
              );
            }
          });
          const listed = markdown.flatMap((uri) => {
            const id = nodeByUri.get(fileKey(uri));
            return id ? [id] : [];
          });
          const others = markdown.filter((uri) => !nodeByUri.has(fileKey(uri)));
          const plan: EditPlan = { manifest: state.manifest };
          if (listed.length > 0) {
            const drop = planDrop(sections, listed, target);
            if (drop.kind === 'move' || drop.kind === 'trash') {
              const options = { extraTaken: (id: string) => state.files(id) };
              const result =
                drop.kind === 'trash'
                  ? trashNodes(sections, drop.ids, options)
                  : moveNodes(sections, drop.ids, drop.target, options);
              if (!result.ok) {
                throw new UserError(result.error);
              }
              sections = result.sections;
              plan.moves = movesFor(project, sections, result.changes);
            }
          }
          if (others.length > 0) {
            const added = addFiles(project, sections, target, others, {
              files: (id) => state.files(id),
              copies,
            });
            sections = added.sections;
            plan.moves = [...(plan.moves ?? []), ...added.moves];
            plan.creates = added.creates;
            plan.folders = [added.folder];
          }
          if (sections === state.manifest.sections) {
            return undefined;
          }
          plan.manifest = { ...state.manifest, sections };
          return plan;
        },
      );
      await this.links.update(project, { moves });
    });
    const skipped = uris.length - markdownFiles.length;
    if (skipped > 0) {
      showWarning(
        `Skipped ${skipped} file${skipped === 1 ? '' : 's'} that ${skipped === 1 ? 'is' : 'are'} not markdown.`,
      );
    }
    if (hidden.length > 0) {
      showWarning(
        `Skipped ${hidden.length} hidden file${hidden.length === 1 ? '' : 's'}: a name that starts with a dot can't be listed in the outline.`,
      );
    }
  }
}

/** Plans adding files that the outline does not list yet. */
function addFiles(
  project: Project,
  sections: Section[],
  target: DropTarget,
  uris: readonly vscode.Uri[],
  disk: {
    files: (sectionId: string) => ReadonlySet<string>;
    copies: ReadonlyMap<string, Uint8Array>;
  },
): {
  sections: Section[];
  moves: FileMove[];
  creates: { uri: vscode.Uri; content: Uint8Array }[];
  folder: vscode.Uri;
} {
  const insert = dropInsertTarget(sections, target);
  const section = insert && findSection(sections, insert.sectionId);
  if (!insert || !section) {
    throw new UserError('Drop the files on a section or a scribble.');
  }
  const folder = project.sectionUri(section);
  const listedNames = sectionFiles(section);
  const taken = new Set([...listedNames, ...disk.files(section.id)]);
  const ids = collectIds(sections);
  const nodes: ScribbleNode[] = [];
  const moves: FileMove[] = [];
  const creates: { uri: vscode.Uri; content: Uint8Array }[] = [];
  for (const uri of uris) {
    const name = baseName(uri);
    const id = newId(ids);
    ids.add(id);
    const alreadyThere = sameFile(vscode.Uri.joinPath(uri, '..'), folder);
    if (alreadyThere) {
      // A file in the target folder: list it as it is, unless the section
      // lists it already under another case (one file on macOS and
      // Windows) or it came twice.
      const lower = name.toLowerCase();
      const known = [...listedNames].some(
        (other) => other.toLowerCase() === lower,
      );
      if (!known) {
        nodes.push({ id, file: name });
        listedNames.add(name);
      }
      continue;
    }
    const fileName = freeFileName(name, taken);
    taken.add(fileName);
    nodes.push({ id, file: fileName });
    const destination = vscode.Uri.joinPath(folder, fileName);
    const copy = disk.copies.get(uri.toString());
    if (copy !== undefined) {
      creates.push({ uri: destination, content: copy });
    } else {
      moves.push({ from: uri, to: destination });
    }
  }
  if (nodes.length === 0) {
    return { sections, moves, creates, folder };
  }
  const result = insertNodes(sections, nodes, insert);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return { sections: result.sections, moves, creates, folder };
}

/** Each uri once, in order. */
function dedupe(uris: readonly vscode.Uri[]): vscode.Uri[] {
  const seen = new Set<string>();
  return uris.filter((uri) => {
    const key = uri.toString();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function parseUriList(list: string): vscode.Uri[] {
  return list
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .flatMap((line) => {
      try {
        return [vscode.Uri.parse(line, true)];
      } catch {
        return [];
      }
    });
}
