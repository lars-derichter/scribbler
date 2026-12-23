import * as vscode from 'vscode';
import { compositeMembers } from '../../core/composite';
import { plural, quotedNames, undoReport } from '../../core/linkReport';
import { mapLimited } from '../../core/util';
import { type PathMove, relinkEdits } from '../../core/links';
import {
  editsStillApplying,
  findWikilinks,
  inverseEdits,
  isLinkableTitle,
  type LineEdit,
  normalizeTitle,
  type Retitle,
  retitleEdits,
  TitleIndex,
  type UndoEdit,
} from '../../core/wikilinks';
import { parseCompositeUri } from '../composite/compositeUri';
import { openFile } from '../editors';
import { assertWritable, isInside, readTextToRewrite } from '../fsUtil';
import { showInfo, showWarning } from '../notify';
import type { Project, ScribbleFile } from '../project/project';
import type { FileMove } from '../project/transaction';

/** A scribble whose title changed, or whose links now go to another one. */
export interface TitleChange {
  /** The scribble links led to, with its title before the change. */
  from: { id: string; title: string };
  /** The scribble links lead to now, with its title as written. */
  to: { id: string; title: string };
}

/** What changed, for `LinkUpkeep.update`. */
export interface LinkChange {
  titles?: readonly TitleChange[];
  /** The files an operation moved or renamed, all of them. */
  moves?: readonly FileMove[];
  /**
   * An open Scroll that is being saved: dirty, but not because of
   * unsaved edits, so the scribbles it shows are updated all the same.
   */
  savingScroll?: vscode.Uri;
}

/** The edits for one scribble's file. */
interface FileEdits {
  scribble: ScribbleFile;
  /** Lines of the text the edits were made on. */
  lines: string[];
  edits: LineEdit[];
  /** The editor's version when the text was read; undefined: from disk. */
  version: number | undefined;
  /** The edits for a text of this file, to plan them again. */
  plan: (text: string) => LineEdit[];
}

/** A text read for a link update, and the editor's version it had. */
interface ReadText {
  text: string;
  version: number | undefined;
}

/**
 * For tests: runs after the edits are planned and before they are
 * applied, to type into a document in between.
 */
export const linkHooks: { beforeApply?: () => Promise<void> } = {};

/**
 * A link update that changed files, to take it back later as part of
 * undoing the operation that caused it (a merge).
 */
export interface LinkUpdate {
  /** The files whose text changed. */
  readonly uris: readonly vscode.Uri[];
  /**
   * Takes the update back where its text is still as it left it, as its
   * own Undo button does; nothing when that was pressed already. Files in
   * `skip` are left alone (the operation's undo put their text back);
   * `moved` says where a file the update changed has gone since. Queues
   * itself with `project.run`.
   */
  undo(options: {
    skip: readonly vscode.Uri[];
    moved: readonly FileMove[];
  }): Promise<void>;
  /**
   * Calls `listener` with the files written when the message's own Undo
   * button took the update back, so the operation's undo can take them as
   * they are now.
   */
  onDidUndo(listener: (uris: readonly vscode.Uri[]) => Promise<void>): void;
}

/** What a link update did, to report it and undo it. */
interface Applied {
  scribble: ScribbleFile;
  uri: vscode.Uri;
  /** Each edit that undoes one link, with what the update wrote there. */
  undo: UndoEdit[];
}

/**
 * Keeps links working when scribbles change: wikilinks to a renamed
 * scribble get its new title, and relative links follow moved files. Edits go into the files as one
 * `WorkspaceEdit` after the operation that caused them has finished, so
 * editors with unsaved changes keep them (and get the edit), and files
 * that were clean are saved. The result is reported with an Undo button.
 * Call inside `project.run`.
 */
export class LinkUpkeep {
  /**
   * Updates the links `change` affects and reports it. Never throws: a
   * problem is reported, and the operation that caused the change stands.
   * Returns what changed, or undefined when no file did.
   */
  async update(
    project: Project,
    change: LinkChange,
  ): Promise<LinkUpdate | undefined> {
    try {
      return await this.updateLinks(project, change);
    } catch (error) {
      showWarning(
        `Scribbler could not update the links: ${(error instanceof Error ? error.message : String(error)).replace(/\.$/, '')}.`,
      );
      return undefined;
    }
  }

  private async updateLinks(
    project: Project,
    change: LinkChange,
  ): Promise<LinkUpdate | undefined> {
    const titles = (change.titles ?? []).filter(
      (title) => title.from.title !== title.to.title,
    );
    const moves = pathMoves(project, change.moves ?? []);
    if ((titles.length === 0 && moves.length === 0) || !project.manifest) {
      return undefined;
    }
    const before = this.titlesBefore(project, titles);
    const retitles: Retitle[] = titles.map((title) => ({
      fromId: title.from.id,
      fromTitle: title.from.title,
      toTitle: title.to.title,
    }));
    const wanted = new Set(
      titles.map((title) => normalizeTitle(title.from.title)),
    );
    // A link cannot hold every title: links to these stay, and are counted.
    const unlinkable = new Map(
      titles
        .filter((title) => !isLinkableTitle(title.to.title))
        .map((title) => [title.from.id, title] as const),
    );
    const stuck = new Map<string, number>();
    // Paths match whatever their case where the file system ignores case
    // by default: Windows, and APFS on macOS. Folding only widens matching
    // to a link that would otherwise break.
    const foldCase =
      process.platform === 'win32' || process.platform === 'darwin';
    const fold = (path: string) => (foldCase ? path.toLowerCase() : path);
    const movedFrom = new Map(
      moves.map((move) => [fold(move.to), move.from] as const),
    );
    const held = this.heldByScrolls(project, change.savingScroll);
    const skipped: ScribbleFile[] = [];
    const unreadable: ScribbleFile[] = [];
    const unlocated: { scribble: ScribbleFile; count: number }[] = [];
    let planned: FileEdits[] = [];
    // What the model knows a scribble links to: only to say which
    // unreadable files matter.
    const knownToLink = (scribble: ScribbleFile) =>
      scribble.links.some((target) => wanted.has(target));
    // Any scribble may link to a moved file or a renamed title, also by
    // text the model has not read yet (another program wrote it a moment
    // ago, or it was typed within the typing delay): read them all, a few
    // at a time, and decide from the text.
    const retitle = titles.length > 0;
    const candidates = [...project.scribbles.values()].filter(
      (scribble) => scribble.exists,
    );
    const texts = await mapLimited(candidates, READ_LIMIT, (scribble) =>
      readText(scribble.uri),
    );
    for (const [index, scribble] of candidates.entries()) {
      const path = projectPath(project, scribble.uri);
      const from = path === undefined ? undefined : movedFrom.get(fold(path));
      const read = texts[index];
      if (read === undefined) {
        // Any file might link to them; only these are known to.
        if ((retitle && knownToLink(scribble)) || from !== undefined) {
          unreadable.push(scribble);
        }
        continue;
      }
      const planFor = (text: string) => {
        const edits = retitle
          ? retitleEdits(findWikilinks(text), before, retitles)
          : [];
        if (path === undefined || moves.length === 0) {
          return { edits, lost: 0 };
        }
        const relinked = relinkEdits(
          text,
          { from: from ?? path, to: path },
          moves,
          { foldCase },
        );
        return {
          edits: merged(edits, relinked.edits),
          lost: relinked.unlocated,
        };
      };
      const { text, version } = read;
      if (retitle && unlinkable.size > 0) {
        for (const link of findWikilinks(text)) {
          const resolved = before.resolve(link.target);
          if (resolved.kind === 'unique' && unlinkable.has(resolved.id)) {
            stuck.set(resolved.id, (stuck.get(resolved.id) ?? 0) + 1);
          }
        }
      }
      const { edits, lost } = planFor(text);
      if (edits.length === 0 && lost === 0) {
        continue;
      }
      if (held.has(scribble.id)) {
        skipped.push(scribble);
        continue;
      }
      if (lost > 0) {
        unlocated.push({ scribble, count: lost });
      }
      if (edits.length > 0) {
        planned.push({
          scribble,
          lines: splitLines(text),
          edits,
          version,
          plan: (now) => planFor(now).edits,
        });
      }
    }
    // Saving writes through links: a file to change must stay in the
    // project. Checked only for those.
    const writable = await mapLimited(planned, READ_LIMIT, (file) =>
      assertWritable(file.scribble.uri, project.folder.uri, 'follow').then(
        () => true,
        () => false,
      ),
    );
    unreadable.push(
      ...planned
        .filter((_, index) => !writable[index])
        .map((file) => file.scribble),
    );
    planned = planned.filter((_, index) => writable[index]);

    const notes: string[] = [];
    const after = this.titlesAfter(project, titles);
    for (const title of titles) {
      const now = after.resolve(title.to.title);
      const others = now.kind === 'ambiguous' ? now.ids.length - 1 : 0;
      // Said only along with links that were updated: no links, no message.
      if (others > 0 && planned.length > 0) {
        notes.push(
          `'${title.to.title}' is also the title of ${others === 1 ? 'another scribble' : `${others} other scribbles`}, so links to it are ambiguous.`,
        );
      }
    }
    for (const [id, count] of stuck) {
      const title = unlinkable.get(id);
      notes.push(
        `${count === 1 ? 'The link' : `${count} links`} to '${title?.from.title ?? id}' ${count === 1 ? 'was' : 'were'} left as ${count === 1 ? 'it is' : 'they are'}: a link cannot hold the new title '${title?.to.title ?? ''}' (|, [[ and ]] end a link). Rename the scribble without them to link to it.`,
      );
    }
    if (unlocated.length > 0) {
      const count = unlocated.reduce((sum, file) => sum + file.count, 0);
      notes.push(
        `${count === 1 ? '1 link' : `${count} links`} in ${names(unlocated.map((file) => file.scribble))} could not be told apart in the text (in a table, split over lines, or the same link also in code), so ${count === 1 ? 'it was' : 'they were'} left as written: check ${count === 1 ? 'it' : 'them'}.`,
      );
    }
    if (skipped.length > 0) {
      notes.push(
        `Links in ${names(skipped)} were left as they are: a Scroll with unsaved changes shows ${skipped.length === 1 ? 'it' : 'them'}.`,
      );
    }
    if (unreadable.length > 0) {
      notes.push(
        `Links in ${names(unreadable)} were left as they are: Scribbler cannot rewrite ${unreadable.length === 1 ? 'that file' : 'those files'} (not UTF-8, or outside the project).`,
      );
    }
    return this.apply(project, planned, notes);
  }

  /** The titles as they were: the model's, with the changes taken back. */
  private titlesBefore(
    project: Project,
    titles: readonly TitleChange[],
  ): TitleIndex {
    const old = new Map(
      titles.map((title) => [title.from.id, title.from.title]),
    );
    const candidates = project
      .titleIndex()
      .all()
      .map((candidate) => ({
        ...candidate,
        title: old.get(candidate.id) ?? candidate.title,
      }));
    for (const [id, title] of old) {
      if (!candidates.some((candidate) => candidate.id === id)) {
        candidates.push({ id, title, trash: false });
      }
    }
    return new TitleIndex(candidates);
  }

  /** The titles now, whether or not the model has read them yet. */
  private titlesAfter(
    project: Project,
    titles: readonly TitleChange[],
  ): TitleIndex {
    const now = new Map(titles.map((title) => [title.to.id, title.to.title]));
    return new TitleIndex(
      project
        .titleIndex()
        .all()
        .map((candidate) => ({
          ...candidate,
          title: now.get(candidate.id) ?? candidate.title,
        })),
    );
  }

  /**
   * The scribbles shown by an open Scroll with unsaved changes: writing
   * their files would make that Scroll's next save conflict.
   */
  private heldByScrolls(
    project: Project,
    saving: vscode.Uri | undefined,
  ): Set<string> {
    const held = new Set<string>();
    const sections = project.manifest?.sections ?? [];
    for (const document of vscode.workspace.textDocuments) {
      const key = parseCompositeUri(document.uri);
      if (
        !document.isDirty ||
        key?.projectKey !== project.key ||
        document.uri.toString() === saving?.toString()
      ) {
        continue;
      }
      for (const id of compositeMembers(sections, key.roots).ids) {
        held.add(id);
      }
    }
    return held;
  }

  /** Applies the edits, saves what was clean, reports, offers Undo. */
  private async apply(
    project: Project,
    planned: readonly FileEdits[],
    notes: readonly string[],
  ): Promise<LinkUpdate | undefined> {
    await linkHooks.beforeApply?.();
    await openReadFromDisk(planned.map((file) => file.scribble.uri));
    // No await from here to applyEdit: a file whose text may have changed
    // since it was read (typed into, or changed on disk) gets its edits
    // planned again on its text now, so no range lands on other
    // characters. VS Code refuses the edit if the text changes after this.
    const files = planned
      .map((file) => {
        const document = openDocument(file.scribble.uri);
        if (
          !document ||
          (file.version !== undefined && document.version === file.version)
        ) {
          return file;
        }
        const text = document.getText();
        if (changedEncoding(text, file.lines)) {
          return { ...file, edits: [] };
        }
        return { ...file, lines: splitLines(text), edits: file.plan(text) };
      })
      .filter((file) => file.edits.length > 0);
    const count = files.reduce((sum, file) => sum + file.edits.length, 0);
    if (count === 0) {
      if (notes.length > 0) {
        showWarning(notes.join(' '));
      }
      return undefined;
    }
    const edit = new vscode.WorkspaceEdit();
    const applied: Applied[] = [];
    for (const file of files) {
      for (const change of file.edits) {
        edit.replace(file.scribble.uri, rangeOf(change), change.text);
      }
      applied.push({
        scribble: file.scribble,
        uri: file.scribble.uri,
        undo: inverseEdits(file.edits, (line) => file.lines[line] ?? ''),
      });
    }
    const uris = files.map((file) => file.scribble.uri);
    const problems = await applyAndSave(edit, uris);
    if (problems === 'refused') {
      showWarning(
        `Scribbler could not update the links, so some may lead nowhere now. ${notes.join(' ')}`.trim(),
      );
      return undefined;
    }
    const unsaved = files
      .filter((file) => problems.some((uri) => sameUri(uri, file.scribble.uri)))
      .map((file) => file.scribble);
    const text = [
      `Updated ${plural(count, 'link')} in ${plural(files.length, 'scribble')}.`,
      ...notes,
      ...unsavedNote(unsaved),
    ].join(' ');
    // Its Undo button and the undo of the operation take it back once.
    let undone = false;
    const listeners: ((uris: readonly vscode.Uri[]) => Promise<void>)[] = [];
    const undoOnce = async (files: readonly Applied[], quiet: boolean) => {
      if (undone) {
        if (!quiet) {
          showWarning('Nothing to undo: the links were put back already.');
        }
        return;
      }
      undone = true;
      const written = await this.undo(project, files);
      if (!quiet && written.length > 0) {
        for (const listener of listeners) {
          await listener(written).catch(() => undefined);
        }
      }
    };
    showInfo(text, [
      {
        title: 'Undo',
        run: () => project.run(() => undoOnce(applied, false)),
      },
      ...openActions(unsaved),
    ]);
    return {
      uris,
      undo: ({ skip, moved }) =>
        project.run(() =>
          undoOnce(
            applied
              .filter((file) => !skip.some((uri) => sameUri(uri, file.uri)))
              .map((file) => ({
                ...file,
                uri:
                  moved.find((move) => sameUri(move.from, file.uri))?.to ??
                  file.uri,
              })),
            true,
          ),
        ),
      onDidUndo: (listener) => {
        listeners.push(listener);
      },
    };
  }

  /**
   * Takes back a link update where its text is still as it left it;
   * returns the files it wrote.
   */
  private async undo(
    project: Project,
    all: readonly Applied[],
  ): Promise<vscode.Uri[]> {
    // As the update itself: a dirty Scroll's scribbles are left alone.
    const held = this.heldByScrolls(project, undefined);
    const skipped = all
      .filter((file) => held.has(file.scribble.id))
      .map((file) => file.scribble);
    const applied = all.filter((file) => !held.has(file.scribble.id));
    const reads = await mapLimited(applied, READ_LIMIT, (file) =>
      readText(file.uri),
    );
    await linkHooks.beforeApply?.();
    await openReadFromDisk(applied.map((file) => file.uri));
    // No await from here to applyEdit, as in `apply`: an open document's
    // text is the one to undo on.
    const edit = new vscode.WorkspaceEdit();
    const uris: vscode.Uri[] = [];
    let undone = 0;
    let changed = 0;
    for (const [index, file] of applied.entries()) {
      const document = openDocument(file.uri);
      const read = reads[index];
      const text =
        document && document.version !== read?.version
          ? document.getText()
          : read?.text;
      if (text === undefined) {
        changed += file.undo.length;
        continue;
      }
      const result = editsStillApplying(text, file.undo);
      changed += result.changed;
      if (result.apply.length === 0) {
        continue;
      }
      for (const change of result.apply) {
        edit.replace(file.uri, rangeOf(change), change.text);
      }
      undone += result.apply.length;
      uris.push(file.uri);
    }
    const report = undoReport({
      undone,
      scribbles: uris.length,
      changed,
      held: skipped.map((scribble) => scribble.title),
    });
    if (undone === 0) {
      showWarning(report.text);
      return [];
    }
    const problems = await applyAndSave(edit, uris);
    if (problems === 'refused') {
      showWarning('Scribbler could not put the links back.');
      return [];
    }
    // Where each file is now: a file the update changed may have moved.
    const unsaved = applied
      .filter((file) => problems.some((uri) => sameUri(uri, file.uri)))
      .map((file) => ({ title: file.scribble.title, uri: file.uri }));
    showInfo(
      [report.text, ...unsavedNote(unsaved)].join(' '),
      openActions(unsaved),
    );
    return uris;
  }
}

/** Files read at once. */
const READ_LIMIT = 8;

/**
 * The text of a scribble's file: its editor's, unsaved changes included,
 * else what is on disk. Undefined when it cannot be read as UTF-8.
 */
async function readText(uri: vscode.Uri): Promise<ReadText | undefined> {
  const open = openDocument(uri);
  if (open) {
    return { text: open.getText(), version: open.version };
  }
  try {
    return { text: (await readTextToRewrite(uri)).text, version: undefined };
  } catch {
    return undefined;
  }
}

/** How long a clean document may take to show what is on disk, in ms. */
const CATCH_UP_MS = 2000;

/**
 * Makes the documents of `uris` hold the text on disk, so the text checked
 * before an edit is the text VS Code edits. A file no editor has open is
 * opened (no editor is shown): read from disk, it can change on disk before
 * the edit. A clean document VS Code already has is waited for, a moment
 * at most, when its file was written outside it (as a merge or a split
 * writes): VS Code reloads it a little later, and saving it before that
 * fails.
 */
async function openReadFromDisk(uris: readonly vscode.Uri[]): Promise<void> {
  await Promise.all(
    uris.map(async (uri) => {
      const open = openDocument(uri);
      if (!open) {
        await vscode.workspace.openTextDocument(uri).then(
          () => undefined,
          () => undefined,
        );
      } else if (!open.isDirty) {
        await caughtUp(open);
      }
    }),
  );
}

/** Waits until a clean document holds its file's text, or the time is up. */
async function caughtUp(document: vscode.TextDocument): Promise<void> {
  const deadline = Date.now() + CATCH_UP_MS;
  for (;;) {
    let disk: string;
    try {
      ({ text: disk } = await readTextToRewrite(document.uri));
    } catch {
      return;
    }
    if (
      document.isDirty ||
      document.getText() === disk ||
      Date.now() > deadline
    ) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * True when `text` has characters that could not be read where the text
 * read before had none: the file is no longer UTF-8, and saving it would
 * lose them. Its links are left as they are.
 */
function changedEncoding(text: string, before: readonly string[]): boolean {
  return (
    text.includes('\uFFFD') && !before.some((line) => line.includes('\uFFFD'))
  );
}

function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/**
 * Applies `edit` and saves the files of `uris` that had no unsaved
 * changes before; returns the files that could not be saved, or
 * 'refused' when VS Code applied nothing.
 */
async function applyAndSave(
  edit: vscode.WorkspaceEdit,
  uris: readonly vscode.Uri[],
): Promise<vscode.Uri[] | 'refused'> {
  const clean = uris.filter((uri) => !openDocument(uri)?.isDirty);
  if (!(await vscode.workspace.applyEdit(edit))) {
    return 'refused';
  }
  const problems: vscode.Uri[] = [];
  for (const uri of clean) {
    const document = openDocument(uri);
    if (document?.isDirty && !(await document.save())) {
      problems.push(uri);
    }
  }
  return problems;
}

/** A scribble's title and its file, for messages and their buttons. */
type Named = Pick<ScribbleFile, 'title' | 'uri'>;

/** Why some changes are in an editor only: they could not be saved. */
function unsavedNote(scribbles: readonly Named[]): string[] {
  if (scribbles.length === 0) {
    return [];
  }
  return [
    scribbles.length === 1
      ? `Could not save ${names(scribbles)}: the change is in its editor, unsaved.`
      : `Could not save ${names(scribbles)}: the changes are in their editors, unsaved.`,
  ];
}

/** Buttons that open the scribbles (their editors are often hidden). */
function openActions(scribbles: readonly Named[]) {
  return scribbles.slice(0, 2).map((scribble) => ({
    title: `Open '${scribble.title}'`,
    run: () => openFile(scribble.uri, { preview: false }),
  }));
}

function sameUri(one: vscode.Uri, other: vscode.Uri): boolean {
  return (
    one.scheme === other.scheme && isInside(one, other) && isInside(other, one)
  );
}

function openDocument(uri: vscode.Uri): vscode.TextDocument | undefined {
  return vscode.workspace.textDocuments.find(
    (document) =>
      document.uri.scheme === uri.scheme &&
      isInside(document.uri, uri) &&
      isInside(uri, document.uri),
  );
}

/** The moves inside the project, as paths in it; others are left out. */
function pathMoves(project: Project, moves: readonly FileMove[]): PathMove[] {
  return moves.flatMap((move) => {
    const from = projectPath(project, move.from);
    const to = projectPath(project, move.to);
    return from === undefined || to === undefined || from === to
      ? []
      : [{ from, to }];
  });
}

/** `uri` as a path in the project folder, with `/`; else undefined. */
function projectPath(project: Project, uri: vscode.Uri): string | undefined {
  const root = project.folder.uri;
  if (!isInside(uri, root)) {
    return undefined;
  }
  const base = root.path.replace(/\/+$/, '');
  return uri.path.slice(base.length + 1) || undefined;
}

/** Both lists of edits in order; one that overlaps an earlier one goes. */
function merged(
  one: readonly LineEdit[],
  other: readonly LineEdit[],
): LineEdit[] {
  const result: LineEdit[] = [];
  for (const edit of [...one, ...other].sort(
    (a, b) => a.line - b.line || a.start - b.start,
  )) {
    const last = result.at(-1);
    if (last && last.line === edit.line && edit.start < last.end) {
      continue;
    }
    result.push(edit);
  }
  return result;
}

function rangeOf(edit: LineEdit): vscode.Range {
  return new vscode.Range(edit.line, edit.start, edit.line, edit.end);
}

/** The scribbles' titles, quoted: `'A' and 'B'`. */
function names(scribbles: readonly Pick<ScribbleFile, 'title'>[]): string {
  return quotedNames(scribbles.map((scribble) => scribble.title));
}
