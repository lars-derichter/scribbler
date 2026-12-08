import * as vscode from 'vscode';
import {
  type CriticKind,
  markTextProblem,
  type NewMark,
  newMarkChange,
} from '../../core/critic';
import { linkProject } from '../links/linkDocuments';
import { UserError } from '../notify';
import type { Project } from '../project/project';
import { registerCommand, type Services } from '../services';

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
  if (target.editor.selection.isEmpty) {
    throw new UserError('Select the text to suggest deleting.');
  }
  await write(target, { kind: 'deletion' });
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
  at: 'selection' | 'cursor' = 'selection',
): Promise<void> {
  const { document } = editor;
  if (document.isClosed) {
    throw new UserError('The editor was closed, so Scribbler changed nothing.');
  }
  const range =
    at === 'cursor'
      ? new vscode.Range(editor.selection.active, editor.selection.active)
      : editor.selection;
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
