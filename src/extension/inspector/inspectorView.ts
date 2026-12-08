import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { guard, UserError } from '../notify';
import type { ScribbleActions } from '../commands/scribbleCommands';
import { openFile } from '../editors';
import { setMetaKey } from '../metadata/metaActions';
import type { OutlineView } from '../outline/outlineView';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import { applyEdit } from '../project/transaction';
import {
  crossProjectMessage,
  explainLeftOut,
  projectState,
  scribblesState,
} from './inspectorState';
import { parseWebviewMessage } from '../../core/inspectorMessages';
import {
  type ExtensionMessage,
  type InspectorState,
  type MetaField,
  type WebviewMessage,
} from '../../core/inspectorProtocol';

export const INSPECTOR_VIEW = 'scribbler.inspector';
const SYNOPSIS_DELAY_MS = 600;

/**
 * The Inspector: a webview below the outline that shows and edits the
 * metadata of the selected scribbles, or the project overview when a
 * section is selected. The selection counts only while the outline is
 * visible; otherwise, or with nothing selected, the active editor's
 * scribble does. The extension holds the state; the webview only renders
 * it.
 */
export class InspectorView
  implements vscode.WebviewViewProvider, vscode.Disposable
{
  private view: vscode.WebviewView | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  /** The state last computed and pushed (or to push once visible). */
  state: InspectorState = { kind: 'empty', message: '' };
  /** A typed synopsis waiting for a pause in typing. */
  private draft:
    | {
        projectKey: string;
        ids: string[];
        value: string;
        timer: ReturnType<typeof setTimeout>;
      }
    | undefined;
  /** How long typing must pause before a synopsis draft is written. */
  synopsisDelayMs = SYNOPSIS_DELAY_MS;
  /** Why each refused webview message was dropped, for tests. */
  readonly dropped: string[] = [];
  /** Extra project facts that other features add, such as session words. */
  private readonly decorators: ((
    state: InspectorState,
    project: Project,
  ) => void)[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly manager: ProjectManager,
    private readonly outline: OutlineView,
    private readonly scribbles: ScribbleActions,
    private readonly testMode: boolean,
    /** The Scribbler output channel, for refused messages. */
    private readonly log: vscode.LogOutputChannel,
  ) {
    this.disposables.push(
      vscode.window.registerWebviewViewProvider(INSPECTOR_VIEW, this),
      manager.onDidChange(() => this.update()),
      manager.onDidChangeWords(() => this.update()),
      outline.onDidChangeSelection(() => this.update()),
      outline.treeView.onDidChangeVisibility(() => this.update()),
      vscode.window.onDidChangeActiveTextEditor(() => this.update()),
    );
    this.update();
  }

  dispose(): void {
    void this.flushDraft();
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /** Lets another feature add facts to the project overview. */
  decorate(decorator: (state: InspectorState, project: Project) => void) {
    this.decorators.push(decorator);
    this.update();
  }

  get resolved(): boolean {
    return this.view !== undefined;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const roots = [
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview'),
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'codicons'),
    ];
    view.webview.options = { enableScripts: true, localResourceRoots: roots };
    view.webview.html = this.html(view.webview);
    // Whatever was typed is written when the Inspector goes away.
    view.onDidDispose(() => {
      void this.flushDraft();
      if (this.view === view) {
        this.view = undefined;
      }
    });
    view.onDidChangeVisibility(() => {
      if (view.visible) {
        this.push();
      } else {
        void this.flushDraft();
      }
    });
    view.webview.onDidReceiveMessage((message: unknown) =>
      this.handle(message),
    );
  }

  /** Recomputes the state from the selection and the model, and pushes it. */
  update(): void {
    this.state = this.compute();
    this.push();
  }

  private push(): void {
    const message: ExtensionMessage = { type: 'state', state: this.state };
    void this.view?.webview.postMessage(message);
  }

  /** What the inspector shows: see the class comment. */
  private compute(): InspectorState {
    const locale = vscode.env.language;
    const selection = this.outline.visibleSelection;
    const scribbles = selection.filter(
      (element) => element.kind === 'scribble',
    );
    let project: Project | undefined;
    let ids: string[] = [];
    let projects = 1;
    if (scribbles.length > 0) {
      const [first] = scribbles;
      project = first && this.outline.provider.project(first);
      ids = scribbles
        .filter((element) => element.projectKey === first?.projectKey)
        .map((element) => element.nodeId);
      projects = new Set(scribbles.map((element) => element.projectKey)).size;
    } else if (selection.length > 0) {
      const [first] = selection;
      project = first && this.outline.provider.project(first);
    } else {
      const uri = vscode.window.activeTextEditor?.document.uri;
      project = uri && this.manager.projectFor(uri);
      const scribble = uri && project?.findByUri(uri);
      if (scribble) {
        ids = [scribble.id];
      }
    }
    project ??= this.manager.list()[0];
    if (!project?.manifest) {
      return {
        kind: 'empty',
        message: 'Open a Scribbler project to see its metadata here.',
      };
    }
    const live = ids.filter((id) => project.scribbles.get(id)?.exists);
    const leftOut = {
      selected: Math.max(scribbles.length, ids.length),
      missing: ids.length - live.length,
      otherProject: scribbles.length - ids.length,
      projects,
    };
    let state: InspectorState | undefined;
    if (live.length === 0 && leftOut.otherProject > 0) {
      state = { kind: 'empty', message: crossProjectMessage(projects) };
    } else if (ids.length > 0 && live.length === 0) {
      state = {
        kind: 'empty',
        message:
          ids.length === 1
            ? 'The file of this scribble is missing. Use Locate File… in the outline to point it to the file.'
            : 'The files of these scribbles are missing. Use Locate File… in the outline to point them to their files.',
      };
    } else if (live.length > 0) {
      state = scribblesState(project, live, locale);
      if (state) {
        explainLeftOut(state, leftOut, locale);
      }
    } else {
      state = projectState(project, locale);
    }
    state ??= { kind: 'empty', message: '' };
    for (const decorate of this.decorators) {
      decorate(state, project);
    }
    return state;
  }

  /**
   * Applies an edit from the webview, then pushes the fresh state (also
   * when the edit failed, so the webview shows what is on disk).
   */
  async handle(raw: unknown): Promise<void> {
    const parsed = parseWebviewMessage(raw, (key) => {
      const manifest = this.manager.get(key)?.manifest;
      return manifest
        ? {
            statuses: manifest.statuses.map(({ id }) => id),
            labels: manifest.labels.map(({ id }) => id),
            hasScribble: (id: string) =>
              this.manager.get(key)?.scribbles.has(id) ?? false,
          }
        : undefined;
    });
    const disabled =
      parsed.ok && this.state.kind === 'scribbles' && 'ids' in parsed.message
        ? this.state.disabled
        : undefined;
    if (!parsed.ok || disabled) {
      // Never written: the webview sent something it should not.
      const reason = parsed.ok
        ? `the Inspector changes nothing now: ${disabled}`
        : parsed.reason;
      this.dropped.push(reason);
      this.log.warn(`Dropped an Inspector message: ${reason}`);
    } else if (parsed.message.type === 'draftSynopsis') {
      this.scheduleDraft(parsed.message);
      return;
    } else {
      const { message } = parsed;
      if (
        message.type === 'setMeta' &&
        message.field === 'synopsis' &&
        this.draft?.projectKey === message.projectKey &&
        this.draft.ids.join() === message.ids.join()
      ) {
        // The committed synopsis replaces the draft.
        clearTimeout(this.draft.timer);
        this.draft = undefined;
      } else {
        await this.flushDraft();
      }
      await guard(this.testMode, () => this.apply(message));
    }
    this.update();
  }

  /** Writes the synopsis after a pause in typing; a newer draft restarts it. */
  private scheduleDraft(message: {
    projectKey: string;
    ids: string[];
    value: string;
  }): void {
    const { projectKey, ids, value } = message;
    if (
      this.draft &&
      (this.draft.projectKey !== projectKey ||
        this.draft.ids.join() !== ids.join())
    ) {
      void this.flushDraft();
    }
    if (this.draft) {
      clearTimeout(this.draft.timer);
    }
    this.draft = {
      projectKey,
      ids,
      value,
      timer: setTimeout(() => void this.flushDraft(), this.synopsisDelayMs),
    };
  }

  /** Writes a waiting synopsis draft now. */
  async flushDraft(): Promise<void> {
    const draft = this.draft;
    if (!draft) {
      return;
    }
    clearTimeout(draft.timer);
    this.draft = undefined;
    const { projectKey, ids, value } = draft;
    await this.manager.track(
      guard(this.testMode, () =>
        this.apply({
          type: 'setMeta',
          projectKey,
          ids,
          field: 'synopsis',
          value,
        }),
      ),
    );
    this.update();
  }

  private async apply(message: WebviewMessage): Promise<void> {
    if (message.type === 'ready') {
      return;
    }
    const project = this.manager.get(message.projectKey);
    if (!project?.manifest) {
      throw new UserError('This Scribbler project is no longer open.');
    }
    switch (message.type) {
      case 'setTitle': {
        const element = this.outline.provider.scribbleElement(
          project,
          message.id,
        );
        await this.scribbles.rename(element, message.title);
        return;
      }
      case 'openScribble': {
        const scribble = project.scribbles.get(message.id);
        if (!scribble?.exists) {
          throw new UserError(
            `The file of '${scribble?.title ?? message.id}' is missing, so Scribbler cannot open it.`,
          );
        }
        await openFile(scribble.uri, { preview: false });
        return;
      }
      case 'newLabel': {
        // The same questions as New Label… in the Set Label… pick.
        const ids = message.ids.filter((id) => project.scribbles.has(id));
        const [first] = ids;
        const label = await vscode.commands.executeCommand<string | undefined>(
          'scribbler.newLabel',
          first && this.outline.provider.scribbleElement(project, first),
        );
        if (label !== undefined) {
          await setMetaKey(this.manager, project, ids, 'label', label);
        }
        return;
      }
      case 'setMeta': {
        const ids = message.ids.filter((id) => project.scribbles.has(id));
        await setMetaKey(
          this.manager,
          project,
          ids,
          message.field,
          frontMatterValue(message.field, message.value),
        );
        return;
      }
      case 'setProjectTarget': {
        const value = message.value ?? undefined;
        await project.run(() =>
          applyEdit(this.manager, project, ({ manifest }) => {
            if (manifest.targets[message.target] === value) {
              return undefined;
            }
            const targets = { ...manifest.targets };
            if (value === undefined) {
              delete targets[message.target];
            } else {
              targets[message.target] = value;
            }
            return { manifest: { ...manifest, targets } };
          }),
        );
        return;
      }
    }
  }

  private html(webview: vscode.Webview): string {
    const nonce = makeNonce();
    const asset = (...path: string[]) =>
      webview
        .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', ...path))
        .toString();
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource}`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${asset('codicons', 'codicon.css')}">
<link rel="stylesheet" href="${asset('webview', 'inspector.css')}">
<title>Inspector</title>
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${asset('webview', 'inspector.js')}"></script>
</body>
</html>`;
  }
}

/** The front matter value for a checked field value from the webview. */
function frontMatterValue(
  field: MetaField,
  value: string | number | null,
): string | number | boolean | undefined {
  if (value === null) {
    return undefined;
  }
  switch (field) {
    case 'include':
      return value === 'include';
    case 'synopsis':
      return String(value).trim() === '' ? undefined : String(value).trim();
    default:
      return value;
  }
}

function makeNonce(): string {
  return randomBytes(16).toString('hex');
}
