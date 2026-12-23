import * as vscode from 'vscode';
import type { Choice } from '../../core/choices';
import {
  formatDate,
  formatWordDelta,
  relativeTime,
  pickableSavePoints,
} from '../../core/git/history';
import { minimalChange } from '../../core/textEdit';
import { countWords } from '../../core/wordcount';
import {
  assertWritable,
  readText,
  readTextToRewrite,
  writeTextAtomic,
} from '../fsUtil';
import { withGitErrors } from '../git/gitErrors';
import { activeVersionDiff, versionUri } from '../git/versions';
import { showInfo, showStatus, UserError } from '../notify';
import { type Project, unsavedText } from '../project/project';
import { registerCommand, type Services } from '../services';
import { readyGit } from './gitCommands';

export function registerVersionCommands(services: Services): void {
  registerCommand(services, 'scribbler.showEarlierVersions', (arg, args) =>
    showEarlierVersions(services, arg, args),
  );
  registerCommand(services, 'scribbler.restoreThisVersion', () =>
    restoreThisVersion(services),
  );
}

/**
 * The scribble a version command acts on: the clicked one in the outline,
 * the file of an editor tab, else the active editor's scribble.
 */
function scribbleTarget(
  services: Services,
  arg: unknown,
  args: unknown,
): { project: Project; nodeId: string } {
  if (arg instanceof vscode.Uri) {
    const project = services.manager.projectFor(arg);
    const scribble = project?.findByUri(arg);
    if (project && scribble) {
      return { project, nodeId: scribble.id };
    }
  } else if (arg !== undefined) {
    const [element] = services.outline.scribbleTargets(arg, args);
    const project = element && services.outline.provider.project(element);
    if (element && project) {
      return { project, nodeId: element.nodeId };
    }
  }
  const uri = vscode.window.activeTextEditor?.document.uri;
  const project = uri && services.manager.projectFor(uri);
  const scribble = uri && project?.findByUri(uri);
  if (project && scribble) {
    return { project, nodeId: scribble.id };
  }
  throw new UserError(
    'Open a scribble, or right-click one in the outline, to see its earlier versions.',
  );
}

/**
 * Show Earlier Versions…: the save points where the scribble's text is
 * not what it is now (each distinct text once, at its newest save point),
 * then a diff of the picked one against the current text.
 */
async function showEarlierVersions(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const { project, nodeId } = scribbleTarget(services, arg, args);
  const scribble = project.scribbles.get(nodeId);
  if (!scribble?.exists) {
    throw new UserError(
      'This scribble has no file, so it has no earlier versions to show.',
    );
  }
  const git = await readyGit(services, project);
  const points = git.state.history ? pickableSavePoints(git.state.history) : [];
  if (points.length === 0) {
    throw new UserError('This project has no save points yet.');
  }
  const versions = await withGitErrors(
    services.log,
    { failed: 'Scribbler could not read the earlier versions.' },
    () =>
      git.core.scribbleVersions(
        nodeId,
        points.map((point) => point.sha),
      ),
  );
  const current = unsavedText(scribble.uri) ?? (await readText(scribble.uri));
  const currentWords = countWords(current);
  const locale = vscode.env.language;
  const now = Date.now();
  const choices: Choice[] = [];
  let newer: string | undefined = current;
  for (const point of points) {
    const version = versions.get(point.sha);
    if (!version || version.text === newer) {
      continue;
    }
    newer = version.text;
    if (version.text === current) {
      continue;
    }
    const delta = formatWordDelta(
      countWords(version.text) - currentWords,
      locale,
    );
    choices.push({
      id: point.sha,
      label: point.name,
      description: [
        relativeTime(point.time * 1000, now, locale),
        delta ? `${delta} vs. now` : 'same words as now',
      ].join(' · '),
      detail: formatDate(point.time * 1000, locale),
      icon: 'history',
    });
  }
  if (choices.length === 0) {
    throw new UserError(
      `'${scribble.title}' is the same in every save point as it is now.`,
    );
  }
  const picked = await services.prompter.pick(choices, {
    title: `Earlier Versions of '${scribble.title}'`,
    placeHolder: 'Pick a save point to compare with the current text',
  });
  const version = picked && versions.get(picked.id);
  if (!picked || !version) {
    return;
  }
  await vscode.commands.executeCommand(
    'vscode.diff',
    versionUri({
      projectKey: project.key,
      sha: picked.id,
      path: version.path,
      label: picked.label,
    }),
    scribble.uri,
    `${scribble.title}: '${picked.label}' ↔ Now`,
  );
}

/**
 * Restore This Version (the diff editor's title bar): the earlier version
 * replaces the current text. An open file gets an editor edit, so Undo in
 * the editor takes it back and nothing is saved; a closed file is written
 * atomically. It makes no save point by itself.
 */
async function restoreThisVersion(services: Services): Promise<void> {
  const diff = activeVersionDiff();
  if (!diff) {
    throw new UserError(
      'Open an earlier version first: right-click a scribble and choose Show Earlier Versions….',
    );
  }
  const { ref, modified } = diff;
  const project = services.manager.get(ref.projectKey);
  const scribble = project?.findByUri(modified);
  if (!project || !scribble) {
    throw new UserError('That scribble is no longer in the project.');
  }
  const git = await readyGit(services, project);
  const version = await withGitErrors(
    services.log,
    { failed: 'Scribbler could not read that version.' },
    () => git.core.fileAt(ref.sha, ref.path),
  );
  if (!version) {
    throw new UserError('That version is no longer in the history.');
  }
  if (!version.utf8) {
    throw new UserError(
      "That version is not UTF-8 text, so Scribbler won't put it back.",
    );
  }
  const text = version.text;
  const document = vscode.workspace.textDocuments.find(
    (candidate) => candidate.uri.toString() === modified.toString(),
  );
  if (document) {
    await assertWritable(modified, project.folder.uri, 'follow');
    const change = minimalChange(document.getText(), text);
    if (change) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        modified,
        new vscode.Range(
          document.positionAt(change.start),
          document.positionAt(change.end),
        ),
        change.insert,
      );
      if (!(await vscode.workspace.applyEdit(edit))) {
        throw new UserError(
          `Could not put the earlier version into ${scribble.fileName}; nothing changed.`,
        );
      }
    }
  } else {
    const { bom } = await readTextToRewrite(modified);
    await writeTextAtomic(modified, bom + text, project.folder.uri, {
      links: 'follow',
    });
  }
  const restored = `Restored '${scribble.title}' as it was in '${ref.label ?? 'the save point'}'.`;
  if (!document) {
    showStatus(restored);
    return;
  }
  // The text is in the editor, unsaved: an instruction the writer needs,
  // so a notification that stays, not a status bar text that fades.
  const undoKey = process.platform === 'darwin' ? 'Cmd+Z' : 'Ctrl+Z';
  showInfo(
    `${restored} Save it to keep it, or press ${undoKey} to take it back.`,
    [
      {
        title: 'Save',
        run: async () => {
          const current = vscode.workspace.textDocuments.find(
            (candidate) => candidate.uri.toString() === modified.toString(),
          );
          await current?.save();
        },
      },
    ],
  );
}
