import * as vscode from 'vscode';
import { newId } from '../../core/ids';
import type { Manifest } from '../../core/manifest';
import { slugify, uniqueFileName } from '../../core/slug';
import {
  bodyLine,
  cleanTitle,
  copiedMeta,
  headingTitle,
  splitAt,
  splitScribbleText,
  suggestTitle,
  type SplitRefusal,
  splitLevels,
  splitTextByHeadings,
  withoutOpeningHeading,
} from '../../core/split';
import { getTitleHeading } from '../../core/markdown';
import {
  collectIds,
  findNode,
  findSection,
  insertNodes,
} from '../../core/tree';
import { mapOffset, sameIgnoringEol } from '../../core/textEdit';
import { detectEol } from '../../core/util';
import { openFile } from '../editors';
import { isComposite } from '../composite/compositeUri';
import { readTextToRewrite } from '../fsUtil';
import { saveAction, showInfo, UserError } from '../notify';
import type { ScribbleElement } from '../outline/outlineProvider';
import type { Project, ScribbleFile } from '../project/project';
import { applyEdit, takenNames } from '../project/transaction';
import { registerCommand, type Services } from '../services';
import { offerUndo, plural, saveFirst, selectQuietly } from './structure';

export function registerSplitCommands(services: Services): void {
  registerCommand(services, 'scribbler.splitAtCursor', async () => {
    if (!(await splitInScrivenings())) {
      await splitAtCursor(services);
    }
  });
  registerCommand(services, 'scribbler.splitWithSelectionAsTitle', async () => {
    if (!(await splitInScrivenings())) {
      await splitWithSelectionAsTitle(services);
    }
  });
  registerCommand(services, 'scribbler.splitByHeadings', async (arg, args) => {
    const inView =
      arg instanceof vscode.Uri ? isComposite(arg) : arg === undefined;
    if (!(inView && (await splitInScrivenings()))) {
      await splitByHeadings(services, arg, args);
    }
  });
}

/**
 * A split asked for in a Scrivenings view does not split there: it opens
 * the scribble under the cursor at the same place, to split in its own
 * editor. Returns false when the active editor is no Scrivenings view.
 */
async function splitInScrivenings(): Promise<boolean> {
  const uri = vscode.window.activeTextEditor?.document.uri;
  if (!uri || !isComposite(uri)) {
    return false;
  }
  const opened = await vscode.commands.executeCommand<
    vscode.TextEditor | undefined
  >('scribbler.openScribbleAtCursor');
  if (opened) {
    showInfo(
      'Split in the scribble itself; Scrivenings shows it again after the split.',
    );
  }
  return true;
}

type LoadedProject = Project & { manifest: Manifest };

/** The scribble in the active editor, which a split acts on. */
interface EditorScribble {
  editor: vscode.TextEditor;
  project: LoadedProject;
  scribble: ScribbleFile;
}

function editorScribble(services: Services): EditorScribble {
  const editor = vscode.window.activeTextEditor;
  const uri = editor?.document.uri;
  const project = uri && services.manager.projectFor(uri);
  const scribble = uri && project?.findByUri(uri);
  if (!editor || !project?.manifest || !scribble) {
    throw new UserError(
      'Open a scribble in the editor and put the cursor where the new scribble should start.',
    );
  }
  checkSplittable(project, scribble);
  return { editor, project: project as LoadedProject, scribble };
}

function checkSplittable(project: Project, scribble: ScribbleFile): void {
  if (project.section(scribble.sectionId)?.kind === 'trash') {
    throw new UserError(
      `'${scribble.title}' is in the Trash. Restore it before you split it.`,
    );
  }
  if (!scribble.exists) {
    throw new UserError(
      `The file ${scribble.fileName} is missing, so there is nothing to split.`,
    );
  }
}

/**
 * The text on disk of `scribble`, shown in `document`, which a split
 * rewrites, and `at`, which maps an offset in the editor onto it. VS Code shows a file
 * with mixed line endings (or CR only) with one kind throughout, without
 * marking it changed; the split then works on the file's own text, so the
 * lines it does not touch keep their bytes.
 */
async function textOnDisk(
  document: vscode.TextDocument,
  scribble: ScribbleFile,
): Promise<{ text: string; at: (offset: number) => number }> {
  const { text } = await readTextToRewrite(scribble.uri);
  const shown = document.getText();
  if (text === shown) {
    return { text, at: (offset) => offset };
  }
  if (!sameIgnoringEol(text, shown)) {
    throw new UserError(
      `The text of '${scribble.title}' in the editor differs from the file on disk. Save it, then split again; Scribbler changed nothing.`,
      [saveAction([scribble.uri])],
    );
  }
  return { text, at: (offset) => mapOffset(shown, text, offset) };
}

/** A scribble a split creates. */
interface NewPart {
  /** For the file name. */
  title: string;
  text: string;
}

/**
 * Writes a split: the original's new text and the new scribbles, right
 * after the original (siblings) or as its first children, in one
 * transaction, and records it for undo. `expected` is the original's text
 * the split was computed from; when the file no longer holds it, nothing
 * changes.
 */
async function applySplit(
  services: Services,
  project: LoadedProject,
  input: {
    nodeId: string;
    title: string;
    expected: string;
    original: string;
    parts: readonly NewPart[];
    placement: 'siblings' | 'children';
  },
): Promise<{ ids: string[]; uris: vscode.Uri[] } | undefined> {
  let created: { ids: string[]; uris: vscode.Uri[] } | undefined;
  let snapshotId = 0;
  await project.run(() =>
    applyEdit(services.manager, project, async (state) => {
      const { sections } = state.manifest;
      const location = findNode(sections, input.nodeId);
      const section = location && findSection(sections, location.sectionId);
      if (!location || !section || section.kind === 'trash') {
        throw new UserError(
          `'${input.title}' is no longer in the outline, so Scribbler changed nothing.`,
        );
      }
      const uri = project.fileUri(section, location.node.file);
      const { text, bom } = await readTextToRewrite(uri);
      if (text !== input.expected) {
        throw new UserError(
          `${location.node.file} changed on disk in the meantime. Try again; Scribbler changed nothing.`,
        );
      }
      const taken = takenNames(state, section);
      const ids = collectIds(sections);
      const nodes = input.parts.map((part) => {
        const file = uniqueFileName(slugify(part.title), taken);
        taken.add(file);
        const id = newId(ids);
        ids.add(id);
        return { id, file };
      });
      const result = insertNodes(
        sections,
        nodes,
        input.placement === 'children'
          ? { sectionId: section.id, parentId: location.node.id, index: 0 }
          : {
              sectionId: section.id,
              parentId: location.parentId,
              index: location.index + 1,
            },
      );
      if (!result.ok) {
        throw new Error(result.error);
      }
      const creates = nodes.map((node, i) => ({
        uri: project.fileUri(section, node.file),
        content: input.parts[i]?.text ?? '',
      }));
      const rewrites = [
        { uri, before: bom + text, after: bom + input.original },
      ];
      created = {
        ids: nodes.map((node) => node.id),
        uris: creates.map((create) => create.uri),
      };
      return {
        manifest: { ...state.manifest, sections: result.sections },
        folders: [project.sectionUri(section)],
        creates,
        rewrites,
        onApplied: (manifest) => {
          snapshotId = services.undo.record(project, {
            kind: 'split',
            title: input.title,
            nodeId: input.nodeId,
            manifest,
            rewrites,
            creates,
            moves: [],
          });
        },
      };
    }),
  );
  if (created) {
    offerUndo(
      project,
      snapshotId,
      `Split '${input.title}' into ${plural(input.parts.length + 1)}`,
    );
  }
  return created;
}

/** Opens a new scribble with the cursor at the start of its body. */
async function openNew(
  services: Services,
  project: LoadedProject,
  id: string,
  uri: vscode.Uri,
  text: string,
): Promise<void> {
  await openFile(uri, {
    cursorLine: bodyLine(text, project.manifest.titleMode),
    preview: false,
  });
  await selectQuietly(services, project, id);
}

// ---------------------------------------------------------------------------
// Split at Cursor

/**
 * Saves the scribble in the editor and waits for the rename that saving a
 * new title can bring; returns the scribble as it is then.
 */
async function saveScribble(
  editor: vscode.TextEditor,
  project: Project,
  scribble: ScribbleFile,
): Promise<ScribbleFile> {
  await saveFirst([editor.document.uri]);
  await project.run(() => Promise.resolve());
  return project.scribbles.get(scribble.id) ?? scribble;
}

async function splitAtCursor(services: Services): Promise<void> {
  const target = editorScribble(services);
  const { editor, project } = target;
  const scribble = await saveScribble(editor, project, target.scribble);
  const document = editor.document;
  const disk = await textOnDisk(document, scribble);
  const text = disk.text;
  const offset = disk.at(document.offsetAt(editor.selection.active));
  const titleMode = project.manifest.titleMode;
  const split = splitAt(text, offset, { titleMode });
  if (!split.ok) {
    throw new UserError(split.message);
  }

  const opening = headingTitle(split.moved);
  let title: string | undefined;
  let body = split.moved;
  if (titleMode === 'heading' && opening) {
    title = opening.title;
    body = opening.body;
  } else {
    title = await services.prompter.input({
      title: 'Split at Cursor',
      prompt: 'Title of the new scribble with the text after the cursor',
      placeHolder: 'Chapter Two',
      value: opening?.title ?? (suggestTitle(split.moved) || 'Untitled'),
      validateInput: (value) =>
        value.trim() === '' ? 'Enter a title for the new scribble.' : undefined,
    });
    if (title === undefined) {
      return;
    }
    // Frontmatter mode: an opening heading that became the title goes, as
    // in Split with Selection as Title. Under another title it stays text.
    if (opening && cleanTitle(title) === cleanTitle(opening.title)) {
      body = withoutOpeningHeading(opening.body);
    }
  }
  const newText = splitScribbleText({
    titleMode,
    title: titleMode === 'heading' && opening ? undefined : title,
    body,
    meta: copiedMeta(text),
    eol: detectEol(text),
  });

  const created = await applySplit(services, project, {
    nodeId: scribble.id,
    title: scribble.title,
    expected: text,
    original: split.original,
    parts: [{ title: cleanTitle(title), text: newText }],
    placement: 'siblings',
  });
  const [id] = created?.ids ?? [];
  const [uri] = created?.uris ?? [];
  if (id && uri) {
    await openNew(services, project, id, uri, newText);
  }
}

// ---------------------------------------------------------------------------
// Split with Selection as Title

const SELECTION_REFUSALS: Record<SplitRefusal, string> = {
  frontmatter:
    'The selection is in the front matter. Select the title of the new scribble in the text.',
  title:
    'The selection is in the title. Select the title of the new scribble on a line below it.',
  empty:
    'There is no text to move to a new scribble. Select the title of the new scribble in the text.',
};

/**
 * The selected range, without the line break at the end of a whole-line
 * selection (triple-click, Expand Line Selection): those end at the start
 * of the next line.
 */
function titleRange(
  document: vscode.TextDocument,
  selection: vscode.Selection,
): vscode.Range {
  const { start, end } = selection;
  return end.line > start.line && end.character === 0
    ? new vscode.Range(start, document.lineAt(end.line - 1).range.end)
    : selection;
}

async function splitWithSelectionAsTitle(services: Services): Promise<void> {
  const target = editorScribble(services);
  const { editor, project } = target;
  const usable = (selection: vscode.Selection) => {
    const range = titleRange(editor.document, selection);
    return (
      editor.selections.length === 1 &&
      range.isSingleLine &&
      editor.document.getText(range).trim() !== ''
    );
  };
  if (!usable(editor.selection)) {
    throw new UserError(
      'Select the title of the new scribble on one line. The split happens at the start of that line.',
    );
  }
  const scribble = await saveScribble(editor, project, target.scribble);
  const document = editor.document;
  const selection = editor.selection;
  if (!usable(selection)) {
    throw new UserError(
      'Saving changed the selection. Select the title of the new scribble again.',
    );
  }
  const disk = await textOnDisk(document, scribble);
  const text = disk.text;
  const offset = disk.at(
    document.offsetAt(new vscode.Position(selection.start.line, 0)),
  );
  const titleMode = project.manifest.titleMode;
  const split = splitAt(text, offset, { titleMode });
  if (!split.ok) {
    throw new UserError(SELECTION_REFUSALS[split.reason]);
  }

  // A heading line becomes the title; any other line stays in the text,
  // below the selected words as the title.
  const opening =
    getTitleHeading(split.moved)?.startLine === 0
      ? headingTitle(split.moved)
      : undefined;
  let title: string;
  let heading: string | undefined;
  let body: string;
  if (opening) {
    title = opening.title;
    heading = titleMode === 'heading' ? undefined : opening.title;
    body =
      titleMode === 'heading'
        ? opening.body
        : withoutOpeningHeading(opening.body);
  } else {
    title = cleanTitle(document.getText(titleRange(document, selection)));
    heading = title;
    body = split.moved;
  }
  const newText = splitScribbleText({
    titleMode,
    title: heading,
    body,
    meta: copiedMeta(text),
    eol: detectEol(text),
  });

  const created = await applySplit(services, project, {
    nodeId: scribble.id,
    title: scribble.title,
    expected: text,
    original: split.original,
    parts: [{ title, text: newText }],
    placement: 'siblings',
  });
  const [id] = created?.ids ?? [];
  const [uri] = created?.uris ?? [];
  if (id && uri) {
    await openNew(services, project, id, uri, newText);
  }
}

// ---------------------------------------------------------------------------
// Split by Headings

/**
 * The scribble Split by Headings acts on: the clicked one in the outline,
 * the editor's file from the editor's context menu, else (from the
 * palette) the one selected in the visible outline, else the active
 * editor's.
 */
function headingsTarget(
  services: Services,
  arg: unknown,
  args: unknown,
): { project: LoadedProject; scribble: ScribbleFile } {
  let project: Project | undefined;
  let scribble: ScribbleFile | undefined;
  const element =
    arg instanceof vscode.Uri
      ? undefined
      : arg === undefined
        ? services.outline.visibleSelection.find(
            (candidate): candidate is ScribbleElement =>
              candidate.kind === 'scribble',
          )
        : services.outline.scribbleTargets(arg, args)[0];
  if (element) {
    project = services.outline.provider.project(element);
    scribble = project?.scribbles.get(element.nodeId);
  } else {
    const uri =
      arg instanceof vscode.Uri
        ? arg
        : vscode.window.activeTextEditor?.document.uri;
    project = uri && services.manager.projectFor(uri);
    scribble = uri && project?.findByUri(uri);
  }
  if (!project?.manifest || !scribble) {
    throw new UserError(
      'Select the scribble to split in the outline, or open it in the editor.',
    );
  }
  checkSplittable(project, scribble);
  return { project: project as LoadedProject, scribble };
}

async function splitByHeadings(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const target = headingsTarget(services, arg, args);
  const project = target.project;
  await saveFirst([target.scribble.uri]);
  // Saving can rename the file to match a new title: wait for that.
  await project.run(() => Promise.resolve());
  const scribble = project.scribbles.get(target.scribble.id) ?? target.scribble;
  const { text } = await readTextToRewrite(scribble.uri);
  const titleMode = project.manifest.titleMode;
  const levels = splitLevels(text, titleMode);
  if (levels.length === 0) {
    throw new UserError(
      `'${scribble.title}' has no headings below its title to split at.`,
    );
  }
  const level = await services.prompter.pick(
    levels.map(({ level, count }) => ({
      id: String(level),
      label: `Level ${level} · ${plural(count, 'heading')}`,
    })),
    {
      title: 'Split by Headings',
      placeHolder: 'Split at the headings of which level?',
    },
  );
  if (!level) {
    return;
  }
  const placement = await services.prompter.pick(
    [
      { id: 'children', label: `As children of ${scribble.title}` },
      { id: 'siblings', label: `As siblings after ${scribble.title}` },
    ],
    {
      title: 'Split by Headings',
      placeHolder: 'Where do the new scribbles go?',
    },
  );
  if (!placement) {
    return;
  }
  const split = splitTextByHeadings(text, Number(level.id), titleMode);
  if (!split.ok) {
    throw new UserError(split.message);
  }
  // Children inherit the original's metadata; siblings get a copy.
  const meta = placement.id === 'siblings' ? copiedMeta(text) : {};
  const eol = detectEol(text);
  const created = await applySplit(services, project, {
    nodeId: scribble.id,
    title: scribble.title,
    expected: text,
    original: split.original,
    parts: split.parts.map((part) => ({
      title: part.title,
      text: splitScribbleText({
        titleMode,
        title: part.title,
        body: part.body,
        meta,
        eol,
      }),
    })),
    placement: placement.id === 'children' ? 'children' : 'siblings',
  });
  const [first] = created?.ids ?? [];
  if (first) {
    await selectQuietly(services, project, first);
  }
}
