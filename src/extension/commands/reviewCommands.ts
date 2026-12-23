import * as vscode from 'vscode';
import { compositeMembers } from '../../core/composite';
import {
  actionResult,
  applyMarks,
  deletionRange,
  type CriticKind,
  type CriticMark,
  findMarks,
  type MarkSummary,
  isChange,
  markAt,
  markChanges,
  marksIn,
  markTextProblem,
  type NewMark,
  newMarkChange,
  type ReviewAction,
} from '../../core/critic';
import { quotedNames } from '../../core/linkReport';
import { walk } from '../../core/tree';
import { parseCompositeUri } from '../composite/compositeUri';
import { readTextToRewrite } from '../fsUtil';
import { linkProject } from '../links/linkDocuments';
import { saveAction, showInfo, showStatus, UserError } from '../notify';
import type { OutlineElement } from '../outline/outlineProvider';
import {
  isElement,
  OUTLINE_KEY,
  OUTLINE_TOOLBAR,
} from '../outline/outlineView';
import type { Project, ScribbleFile } from '../project/project';
import { applyEdit, type FileRewrite } from '../project/transaction';
import {
  isReviewElement,
  locateMark,
  OPEN_MARK_COMMAND,
  type ReviewElement,
} from '../review/reviewView';
import { registerCommand, type Services } from '../services';
import { plural, UNDO_COMMAND } from './structure';
import { isDirtyAt } from '../openDocuments';

/** An editor whose text can be reviewed: a scribble or a Scroll. */
interface ReviewEditor {
  editor: vscode.TextEditor;
  project: Project;
  scroll: boolean;
}

export function registerReviewCommands(services: Services): void {
  registerCommand(services, 'scribbler.addComment', () => addComment(services));
  registerCommand(services, 'scribbler.suggestInsertion', () =>
    suggestInsertion(services),
  );
  registerCommand(services, 'scribbler.suggestDeletion', () =>
    suggestDeletion(services),
  );
  registerCommand(services, 'scribbler.suggestReplacement', () =>
    suggestReplacement(services),
  );
  for (const [command, action] of [
    ['scribbler.acceptChange', 'accept'],
    ['scribbler.rejectChange', 'reject'],
    ['scribbler.resolveComment', 'resolve'],
  ] as const) {
    registerCommand(services, command, (uri, offset) =>
      decideOne(services, action, uri, offset),
    );
  }
  registerCommand(services, OPEN_MARK_COMMAND, (element) =>
    openMark(services, element),
  );
  for (const [command, action] of [
    ['scribbler.acceptAllChanges', 'accept'],
    ['scribbler.rejectAllChanges', 'reject'],
    ['scribbler.resolveAllComments', 'resolve'],
  ] as const) {
    registerCommand(services, command, (arg, args) =>
      decideAll(services, action, arg, args),
    );
  }
}

/**
 * For tests: runs after Accept All (and the others) on scribbles from the
 * outline has read and planned them, and before it writes anything.
 */
export const reviewHooks: {
  beforeApply?: () => Promise<void>;
  /**
   * Called at each step of planning an import of a reviewed Word file:
   * true stops it, as Cancel does.
   */
  planStep?: (step: string) => boolean;
} = {};

/** How messages say what an action did. */
const DONE: Record<ReviewAction, string> = {
  accept: 'Accepted',
  reject: 'Rejected',
  resolve: 'Resolved',
};

/** What an action works on, in messages: "change" or "comment". */
function noun(action: ReviewAction): string {
  return action === 'resolve' ? 'comment' : 'change';
}

/** A mark of the Review view: its scribble, and the mark in its text. */
interface ReviewTarget {
  project: Project;
  scribble: ScribbleFile;
  summary: MarkSummary;
  document: vscode.TextDocument;
  mark: CriticMark;
}

/**
 * The scribble and mark a Review view item stands for, its document
 * opened. Refused when the mark is no longer there.
 */
async function reviewTarget(
  services: Services,
  element: ReviewElement & { kind: 'mark' },
): Promise<ReviewTarget> {
  const project = services.manager.get(element.projectKey);
  const scribble = project?.scribbles.get(element.nodeId);
  const summary = scribble?.marks[element.index];
  if (!project || !scribble || !summary) {
    throw new UserError(
      'That mark is no longer there, so Scribbler changed nothing.',
    );
  }
  const document = await vscode.workspace.openTextDocument(scribble.uri);
  const mark = locateMark(document, summary, element.index);
  if (!mark) {
    throw new UserError(
      `That mark is no longer in '${scribble.title}', so Scribbler changed nothing.`,
    );
  }
  return { project, scribble, summary, document, mark };
}

/** Clicking a Review view item: opens its scribble with the mark selected. */
async function openMark(services: Services, element: unknown): Promise<void> {
  if (!isReviewElement(element) || element.kind !== 'mark') {
    return;
  }
  const { document, mark } = await reviewTarget(services, element);
  const range = new vscode.Range(
    document.positionAt(mark.start),
    document.positionAt(mark.end),
  );
  await vscode.window.showTextDocument(document, {
    preview: true,
    selection: new vscode.Selection(range.end, range.start),
  });
}

/**
 * Accept Change, Reject Change, Resolve Comment: the mark at the cursor
 * of the active editor, at `offset` in the open document `uri` (from a
 * code action), or of a Review view item. An item's scribble is shown,
 * and saved after the change when it had no unsaved changes before, so a
 * later Accept All on it is not refused.
 */
async function decideOne(
  services: Services,
  action: ReviewAction,
  uriArg?: unknown,
  offsetArg?: unknown,
): Promise<void> {
  if (isReviewElement(uriArg) && uriArg.kind === 'mark') {
    const {
      project,
      scribble,
      document,
      mark: seen,
      summary,
    } = await reviewTarget(services, uriArg);
    fittingResult(seen, action);
    refuseHeld(project, [scribble]);
    const wasDirty = document.isDirty;
    await vscode.window.showTextDocument(document, {
      preview: true,
      preserveFocus: true,
      selection: new vscode.Range(
        document.positionAt(seen.start),
        document.positionAt(seen.start),
      ),
    });
    // Found again: the text may have changed while the editor opened.
    const mark = locateMark(document, summary, uriArg.index);
    if (!mark) {
      throw new UserError('That mark is gone, so Scribbler changed nothing.');
    }
    const result = fittingResult(mark, action);
    refuseHeld(project, [scribble]);
    await applyInDocument(document, document.getText(), [mark], () => result);
    if (!wasDirty) {
      await document.save();
    }
    return;
  }
  let document: vscode.TextDocument;
  let offset: number;
  if (typeof uriArg === 'string' && typeof offsetArg === 'number') {
    // The code action passes the document's own uri string: the same
    // document, the Scroll's query included, not another spelling of it.
    const found = vscode.workspace.textDocuments.find(
      (candidate) => candidate.uri.toString() === uriArg,
    );
    if (!found) {
      throw new UserError(
        'That document is no longer open, so Scribbler changed nothing.',
      );
    }
    document = found;
    offset = offsetArg;
  } else {
    const { editor } = reviewEditor(services);
    document = editor.document;
    offset = document.offsetAt(editor.selection.active);
  }
  const where = linkProject(services.manager, document);
  if (!where) {
    throw new UserError(
      'Open a scribble or a Scroll to suggest changes or comment in it.',
    );
  }
  const text = document.getText();
  const mark = markAt(
    findMarks(text, { frontMatter: !where.scroll }).marks,
    offset,
  );
  if (!mark) {
    throw new UserError(
      action === 'resolve'
        ? 'There is no comment at the cursor.'
        : 'There is no suggested change at the cursor.',
    );
  }
  const result = fittingResult(mark, action, ' at the cursor');
  await applyInDocument(document, text, [mark], () => result);
}

/** What `action` makes of `mark`; refused when it does not apply to it. */
function fittingResult(
  mark: CriticMark,
  action: ReviewAction,
  where = '',
): string {
  const result = actionResult(mark, action);
  if (result === undefined) {
    throw new UserError(
      isChange(mark)
        ? `The mark${where} is a suggested change: accept or reject it.`
        : `The mark${where} is a comment: resolve it.`,
    );
  }
  return result;
}

/**
 * Applies what `choose` gives for `marks` to an open document as one
 * `WorkspaceEdit`, so its editor's Undo takes it back. `text` must be the
 * document's text now: nothing awaited since it was read.
 */
async function applyInDocument(
  document: vscode.TextDocument,
  text: string,
  marks: readonly CriticMark[],
  choose: (mark: CriticMark) => string | undefined,
): Promise<void> {
  const edit = new vscode.WorkspaceEdit();
  for (const change of markChanges(text, marks, choose)) {
    edit.replace(
      document.uri,
      new vscode.Range(
        document.positionAt(change.start),
        document.positionAt(change.end),
      ),
      change.insert,
    );
  }
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new UserError('VS Code did not apply the change.');
  }
}

/**
 * Accept All Changes, Reject All Changes, Resolve All Comments. From the
 * outline (a context menu, its keys): the selected scribbles, and the
 * scribbles of selected sections, in their files. From the palette: in
 * the active scribble or Scroll, the selection if there is one, else the
 * whole text; or the outline's selection when the writer used it last.
 */
async function decideAll(
  services: Services,
  action: ReviewAction,
  arg?: unknown,
  args?: unknown,
): Promise<void> {
  if (isReviewElement(arg)) {
    await decideInReview(services, action, arg);
    return;
  }
  if (isElement(arg) || arg === OUTLINE_KEY || arg === OUTLINE_TOOLBAR) {
    await decideInFiles(services, action, services.outline.targets(arg, args));
    return;
  }
  const editor = vscode.window.activeTextEditor;
  const where = editor && linkProject(services.manager, editor.document);
  const targets = services.outline.targets();
  const active = services.outline.activeScribble();
  const editorFirst =
    where !== undefined &&
    (where.scroll ||
      targets.length === 0 ||
      (targets.length === 1 && targets[0] === active));
  if (editor && editorFirst) {
    await decideInEditor(editor, where.scroll, action);
    return;
  }
  if (targets.length === 0) {
    throw new UserError(
      'Open a scribble or a Scroll, or select scribbles in the Outline, to review them.',
    );
  }
  await decideInFiles(services, action, targets);
}

/** The action for every mark it applies to in an editor's selection or text. */
async function decideInEditor(
  editor: vscode.TextEditor,
  scroll: boolean,
  action: ReviewAction,
): Promise<void> {
  const { document, selection } = editor;
  const text = document.getText();
  const all = findMarks(text, { frontMatter: !scroll }).marks;
  const marks = (
    selection.isEmpty
      ? all
      : marksIn(
          all,
          document.offsetAt(selection.start),
          document.offsetAt(selection.end),
        )
  ).filter((mark) => actionResult(mark, action) !== undefined);
  const where = selection.isEmpty ? '' : ' in the selection';
  if (marks.length === 0) {
    throw new UserError(
      action === 'resolve'
        ? `There are no comments to resolve${where}.`
        : `There are no suggested changes to ${action}${where}.`,
    );
  }
  await applyInDocument(document, text, marks, (mark) =>
    actionResult(mark, action),
  );
  showStatus(`${DONE[action]} ${plural(marks.length, noun(action))}${where}`);
}

/** The action in the files of the scribbles `elements` name. */
async function decideInFiles(
  services: Services,
  action: ReviewAction,
  elements: readonly OutlineElement[],
): Promise<void> {
  const reviewable = elements.filter(
    (element) => element.kind === 'scribble' || element.kind === 'section',
  );
  if (new Set(reviewable.map((element) => element.projectKey)).size > 1) {
    throw new UserError(
      'The selected scribbles belong to different projects. Select scribbles and sections of one project to review them.',
    );
  }
  const [first] = reviewable;
  const project = first && services.outline.provider.project(first);
  const manifest = project?.manifest;
  if (!project || !manifest) {
    throw new UserError(
      'Select scribbles or sections in the Outline to review them.',
    );
  }
  const wanted = new Set(
    reviewable.map((element) =>
      element.kind === 'scribble' ? element.nodeId : '',
    ),
  );
  const sections = new Set(
    reviewable.map((element) =>
      element.kind === 'section' ? element.sectionId : '',
    ),
  );
  const ids: string[] = [];
  walk(manifest.sections, ({ node, sectionId }) => {
    if (wanted.has(node.id) || sections.has(sectionId)) {
      ids.push(node.id);
    }
  });
  await reviewScribbles(services, project, ids, action);
}

/**
 * The action in the files of a Review view group: one scribble, or every
 * scribble of a project outside the Trash.
 */
async function decideInReview(
  services: Services,
  action: ReviewAction,
  element: ReviewElement,
): Promise<void> {
  const project = services.manager.get(element.projectKey);
  const manifest = project?.manifest;
  if (!project || !manifest) {
    throw new UserError(
      'That project is no longer open, so Scribbler changed nothing.',
    );
  }
  if (element.kind !== 'project') {
    await reviewScribbles(services, project, [element.nodeId], action);
    return;
  }
  const ids: string[] = [];
  walk(
    manifest.sections.filter((section) => section.kind !== 'trash'),
    ({ node }) => {
      if ((project.scribbles.get(node.id)?.marks.length ?? 0) > 0) {
        ids.push(node.id);
      }
    },
  );
  await reviewScribbles(services, project, ids, action);
}

/** "accepting the changes", "resolving the comments". */
function doing(action: ReviewAction): string {
  return action === 'accept'
    ? 'accepting the changes'
    : action === 'reject'
      ? 'rejecting the changes'
      : 'resolving the comments';
}

/** `'Calm'`, or `3 scribbles`. */
function which(scribbles: readonly ScribbleFile[]): string {
  return scribbles.length === 1
    ? `'${scribbles[0]?.title ?? ''}'`
    : plural(scribbles.length);
}

/**
 * Accepts, rejects or resolves every mark the action applies to in the
 * files of the scribbles `ids`, as one transaction (`applyEdit`), and
 * offers Undo. Refused, changing nothing, while one of them has unsaved
 * changes in an editor (with a Save button) or is shown by a Scroll with
 * unsaved changes. Each file is read and planned inside the transaction,
 * which writes nothing when a file changed on disk or got unsaved changes
 * since.
 */
export async function reviewScribbles(
  services: Services,
  project: Project,
  ids: readonly string[],
  action: ReviewAction,
): Promise<void> {
  const scribbles = ids
    .map((id) => project.scribbles.get(id))
    .filter((scribble): scribble is ScribbleFile => scribble?.exists === true);
  if (scribbles.length === 0) {
    throw new UserError('There is no scribble with a file to review.');
  }
  const choose = (mark: CriticMark) => actionResult(mark, action);
  let count = 0;
  let changed: ScribbleFile[] = [];
  let snapshotId: number | undefined;
  const title = `${doing(action)} in ${which(scribbles)}`;
  const applied = await project.run(() =>
    applyEdit(services.manager, project, async (state) => {
      const dirty = scribbles.filter((scribble) => isDirty(scribble.uri));
      if (dirty.length > 0) {
        throw new UserError(
          `${quotedNames(dirty.map((scribble) => scribble.title))} ${dirty.length === 1 ? 'has' : 'have'} unsaved changes. Save ${dirty.length === 1 ? 'it' : 'them'}, then try again; Scribbler changed nothing.`,
          [saveAction(dirty.map((scribble) => scribble.uri))],
        );
      }
      refuseHeld(project, scribbles);
      count = 0;
      changed = [];
      const rewrites: FileRewrite[] = [];
      for (const scribble of scribbles) {
        const { text, bom } = await readTextToRewrite(scribble.uri);
        const marks = findMarks(text).marks.filter(
          (mark) => choose(mark) !== undefined,
        );
        if (marks.length === 0) {
          continue;
        }
        rewrites.push({
          uri: scribble.uri,
          before: bom + text,
          after: bom + applyMarks(text, marks, choose),
        });
        count += marks.length;
        changed.push(scribble);
      }
      if (rewrites.length === 0) {
        return undefined;
      }
      await reviewHooks.beforeApply?.();
      return {
        manifest: state.manifest,
        rewrites,
        onApplied: (manifest) => {
          snapshotId = services.undo.record(project, {
            kind: 'review',
            title,
            nodeId: undefined,
            manifest,
            rewrites,
            creates: [],
            moves: [],
          });
        },
      };
    }),
  );
  if (!applied) {
    showInfo(
      action === 'resolve'
        ? `There are no comments to resolve in ${which(scribbles)}.`
        : `There are no suggested changes to ${action} in ${which(scribbles)}.`,
    );
    return;
  }
  const id = snapshotId;
  showInfo(
    `${DONE[action]} ${plural(count, noun(action))} in ${which(changed)}.`,
    id === undefined
      ? []
      : [
          {
            title: 'Undo',
            run: () =>
              vscode.commands.executeCommand(UNDO_COMMAND, project.key, id),
          },
        ],
  );
}

export function isDirty(uri: vscode.Uri): boolean {
  return isDirtyAt(uri);
}

/**
 * Refuses when an open Scroll with unsaved changes shows one of
 * `scribbles`: saving it would write its text over theirs.
 */
export function refuseHeld(
  project: Project,
  scribbles: readonly ScribbleFile[],
): void {
  const held = heldByScrolls(project);
  const shown = scribbles.filter((scribble) => held.has(scribble.id));
  if (shown.length > 0) {
    throw new UserError(
      `A Scroll with unsaved changes shows ${quotedNames(shown.map((scribble) => scribble.title))}. Save or revert the Scroll, then try again; Scribbler changed nothing.`,
    );
  }
}

/** The scribbles an open Scroll with unsaved changes shows. */
function heldByScrolls(project: Project): Set<string> {
  const held = new Set<string>();
  const sections = project.manifest?.sections ?? [];
  for (const document of vscode.workspace.textDocuments) {
    const key = parseCompositeUri(document.uri);
    if (document.isDirty && key?.projectKey === project.key) {
      for (const id of compositeMembers(sections, key.roots).ids) {
        held.add(id);
      }
    }
  }
  return held;
}

/** The active editor, when it shows a scribble or a Scroll. */
export function reviewEditor(services: Services): ReviewEditor {
  const editor = vscode.window.activeTextEditor;
  const where = editor && linkProject(services.manager, editor.document);
  if (!editor || !where) {
    throw new UserError(
      'Open a scribble or a Scroll to suggest changes or comment in it.',
    );
  }
  return { editor, ...where };
}

/**
 * Add Comment…: a comment on the selected text (a highlight with a
 * comment), or at the cursor without a selection.
 */
async function addComment(services: Services): Promise<void> {
  const target = reviewEditor(services);
  const { selection } = target.editor;
  check(target, selection, { kind: 'comment', note: 'x' });
  const note = await services.prompter.input({
    title: 'Add Comment',
    prompt: selection.isEmpty
      ? 'The comment to add at the cursor'
      : 'The comment on the selected text',
    placeHolder: 'Is this the right date?',
    validateInput: (value) => noteProblem(value, 'comment'),
  });
  if (note === undefined) {
    return;
  }
  await write(target, { kind: 'comment', note: note.trim() });
}

/** Suggest Insertion…: text to insert at the cursor. */
async function suggestInsertion(services: Services): Promise<void> {
  const target = reviewEditor(services);
  const at = new vscode.Selection(
    target.editor.selection.active,
    target.editor.selection.active,
  );
  check(target, at, { kind: 'insertion', text: 'x' });
  const text = await services.prompter.input({
    title: 'Suggest Insertion',
    prompt: 'The text to suggest inserting at the cursor',
    placeHolder: 'a few words',
    validateInput: (value) => noteProblem(value, 'insertion'),
  });
  if (text === undefined) {
    return;
  }
  await write(target, { kind: 'insertion', text }, 'cursor');
}

/** Suggest Deletion: marks the selected text for deletion. */
async function suggestDeletion(services: Services): Promise<void> {
  const target = reviewEditor(services);
  const { document, selection } = target.editor;
  if (selection.isEmpty) {
    throw new UserError('Select the text to suggest deleting.');
  }
  // The markers that make a line a list item, quote or heading stay.
  const range = deletionRange(document.getText(), {
    start: document.offsetAt(selection.start),
    end: document.offsetAt(selection.end),
  });
  if (!range) {
    throw new UserError(
      'The selection holds only list, quote or heading markers. Select the text to suggest deleting.',
    );
  }
  await write(
    target,
    { kind: 'deletion' },
    new vscode.Range(
      document.positionAt(range.start),
      document.positionAt(range.end),
    ),
  );
}

/** Suggest Replacement…: the selected text, to be replaced by new text. */
async function suggestReplacement(services: Services): Promise<void> {
  const target = reviewEditor(services);
  const { selection, document } = target.editor;
  if (selection.isEmpty) {
    throw new UserError('Select the text to suggest replacing.');
  }
  check(target, selection, { kind: 'substitution', text: 'x' });
  const old = document.getText(selection);
  const text = await services.prompter.input({
    title: 'Suggest Replacement',
    prompt: 'The text to put in place of the selected text',
    placeHolder: 'the new text',
    value: old,
    validateInput: (value) =>
      value === old
        ? 'Change the text to suggest a replacement.'
        : noteProblem(value, 'substitution', true),
  });
  if (text === undefined) {
    return;
  }
  await write(target, { kind: 'substitution', text });
}

/** Why typed text cannot go into a mark; empty text only where allowed. */
function noteProblem(
  value: string,
  kind: CriticKind,
  emptyAllowed = false,
): string | undefined {
  if (!emptyAllowed && value.trim() === '') {
    return kind === 'comment' ? 'Enter a comment.' : 'Enter the text.';
  }
  return markTextProblem(value, kind);
}

/** Refuses a mark that cannot go at `range`, before asking for its text. */
function check(
  { editor, scroll }: ReviewEditor,
  range: vscode.Range,
  mark: NewMark,
): void {
  const { document } = editor;
  const result = newMarkChange(
    document.getText(),
    {
      start: document.offsetAt(range.start),
      end: document.offsetAt(range.end),
    },
    mark,
    { frontMatter: !scroll },
  );
  if (!result.ok) {
    throw new UserError(result.reason);
  }
}

/**
 * Writes `mark` at the editor's selection (or at its cursor) as a
 * `WorkspaceEdit`, so the editor's Undo takes it back. The selection is
 * read now, after any question: the editor has moved it along with
 * typing meanwhile.
 */
async function write(
  { editor, scroll }: ReviewEditor,
  mark: NewMark,
  at: 'selection' | 'cursor' | vscode.Range = 'selection',
): Promise<void> {
  const { document } = editor;
  if (document.isClosed) {
    throw new UserError('The editor was closed, so Scribbler changed nothing.');
  }
  const range =
    at === 'cursor'
      ? new vscode.Range(editor.selection.active, editor.selection.active)
      : at === 'selection'
        ? editor.selection
        : at;
  const result = newMarkChange(
    document.getText(),
    {
      start: document.offsetAt(range.start),
      end: document.offsetAt(range.end),
    },
    mark,
    { frontMatter: !scroll },
  );
  if (!result.ok) {
    throw new UserError(result.reason);
  }
  const { change } = result;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(
      document.positionAt(change.start),
      document.positionAt(change.end),
    ),
    change.insert,
  );
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new UserError('VS Code did not apply the change.');
  }
  const end = document.positionAt(change.start + change.insert.length);
  editor.selection = new vscode.Selection(end, end);
}
