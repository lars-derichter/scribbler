import { openedFolders } from './commands/cloneCommands';
import type { FakeGitHub } from './git/fakeGitHub';
import type { Composites } from './commands/compositeCommands';
import type { MarkerLook } from './composite/compositeDecorations';
import type {
  CriticDecorations,
  CriticLookRange,
} from './review/criticDecorations';
import { markCache } from './review/documentMarks';
import type { ReviewElement, ReviewView } from './review/reviewView';
import { fileKey, writeFaults } from './fsUtil';
import { IMPORT_LIMITS } from '../core/import';
import { readLimits } from './import/reader';
import * as vscode from 'vscode';
import type { ScribbleNode } from '../core/manifest';
import { exportHooks, exportOutcomes } from './export/exporter';
import type { ExportElement, ExportsView } from './export/exportsView';
import { openerHooks } from './export/openers';
import { linkChecks } from './links/linkDiagnostics';
import { linkHooks } from './links/linkUpkeep';
import { fontHooks, fontInstalled, installFont } from './fonts/fontInstaller';
import { extensionHooks } from './setup/extensionInstaller';
import type { WritingFont } from '../core/fonts';
import { possibleSettings, type SetupSetting } from '../core/writingSetup';
import { resetFontOffers } from './setup/writingSetup';
import { reviewHooks } from './commands/reviewCommands';
import { wordReviewShown } from './commands/wordReviewCommands';
import { activeEditorFlags } from './commands/openCommands';
import { pressMessageButton, shownMessages } from './notify';
import type { InspectorState } from '../core/inspectorProtocol';
import type { InspectorView } from './inspector/inspectorView';
import type { OutlineElement } from './outline/outlineProvider';
import type { OutlineView } from './outline/outlineView';
import type { Project } from './project/project';
import { canUndo, type UndoStore } from './project/undo';
import type { ProjectManager } from './project/projectManager';
import type { QueuedPrompter } from './prompts';
import type { WordCountStatusBar } from './statusBar';
import type { GitFeature } from './git/gitFeature';
import { shownChanges } from './git/changesEditor';
import { gitFaults } from './git/runner';
import type { GitStatusBar } from './git/gitStatusBar';
import type { AutosaveOutcome } from './git/projectGit';
import type {
  SavePointElement,
  SavePointsProvider,
} from './git/savePointsView';

export interface PlainNode {
  id: string;
  file: string;
  title: string;
  words: number;
  exists: boolean;
  children: PlainNode[];
}

export interface PlainSection {
  id: string;
  title: string;
  folder: string;
  files: string[];
  children: PlainNode[];
}

export interface PlainProject {
  folder: string;
  title: string;
  errors: { message: string; line?: number }[];
  sections: PlainSection[];
}

/** A tree item as the Outline shows it, with its children. */
export interface OutlineNode {
  id: string;
  kind: string;
  label: string;
  description?: string;
  tooltip?: string;
  /** What a screen reader says for the item, when it is set. */
  ariaLabel?: string;
  icon?: string;
  /** ThemeColor id of the icon, if tinted. */
  iconColor?: string;
  contextValue?: string;
  resourceUri?: string;
  command?: string;
  collapsible: 'none' | 'collapsed' | 'expanded';
  children: OutlineNode[];
}

/** A project's history state, as plain data. */
export interface PlainGitState {
  kind: string;
  /** The project's `git` settings, as last read from the manifest. */
  autosave: boolean;
  changes: number;
  blocked?: string;
  pending: string[];
  entries: { name: string; kind: string; autosaves: number }[];
  lastSavePoint?: string;
}

/** A changes editor Scribbler opened: each file's two versions. */
export interface PlainChanges {
  title: string;
  files: { label: string; original: string; modified: string }[];
}

/** What `activate` returns in test mode, for e2e assertions. */
export interface TestApi {
  readonly prompter: QueuedPrompter;
  /** The GitHub the extension talks to: no network, no sign-in. */
  readonly github: FakeGitHub;
  /** Folders Open Project from Server would have opened, oldest first. */
  readonly openedFolders: { folder: string; newWindow: boolean }[];
  readonly messages: { level: string; text: string; actions?: string[] }[];
  /** Presses a button of the newest message that has it; waits for it. */
  pressMessageButton(title: string, startsWith?: string): Promise<void>;
  /** The output path and compile result of the last export. */
  lastExport(): { output: string; result: unknown } | undefined;
  /**
   * The plan and the report Import Reviewed Word File showed last; the
   * report is unset until Open Report shows it.
   */
  wordReview(): { report?: string };
  /** Every line written to the Scribbler output channel, as `level: text`. */
  log(): string[];
  /**
   * Runs `hook` in every export after it read the project and before it
   * compiles; undefined removes it.
   */
  exportHook(hook: (() => Promise<void>) | undefined): void;
  /** How many times exports have compiled the project so far. */
  compiles(): number;
  /**
   * Runs `hook` in every link update and its Undo after the edits are
   * planned and before they are applied; undefined removes it.
   */
  linkHook(hook: (() => Promise<void>) | undefined): void;
  /**
   * Replaces the network and the font folders of font installs; undefined
   * restores them. Tests never touch the real font folder.
   */
  fonts(hooks: typeof fontHooks | undefined): void;
  /**
   * Replaces VS Code's extensions in the writing setup: which ones count as
   * installed, and installing one; undefined restores them. Tests never
   * install from the Marketplace.
   */
  extensions(hooks: typeof extensionHooks | undefined): void;
  /** Installs `font` as Scribbler does, through the hooks. */
  installFont(font: WritingFont): Promise<void>;
  /** Whether `font` counts as installed, through the hooks. */
  fontInstalled(font: WritingFont): Promise<boolean>;
  /** Every setting the writing setup can write, with each value. */
  writingSetupSettings(): SetupSetting[];
  /**
   * Forgets this session's offers of a project's font, as a new session
   * would; with `declined`, the Don't Ask Again answers too.
   */
  resetFontOffers(declined: boolean): Promise<void>;
  /** Waits until pending loads and reloads have finished. */
  idle(): Promise<void>;
  /** How often the model fired a whole change and a words-only change. */
  changes(): { all: number; words: number };
  projects(): PlainProject[];
  /** The whole Outline, as `getChildren` and `getTreeItem` return it. */
  outline(): Promise<OutlineNode[]>;
  /** The element of a section or scribble, to pass to commands. */
  element(folder: string, id: string): OutlineElement | undefined;
  /** The element of an unlisted file in a section. */
  unlistedFile(
    folder: string,
    sectionId: string,
    fileName: string,
  ): OutlineElement | undefined;
  /** The Outline's current selection, as element keys. */
  selection(): string[];
  /** Selects a scribble or section in the Outline, as a click would. */
  select(folder: string, id: string): Promise<void>;
  /**
   * Makes these scribbles and sections (`[folder, id]`) the outline's
   * selection, as a multi-selection in the view would, without the
   * keyboard; the view itself does not show it.
   */
  selectMany(items: [string, string][]): void;
  /**
   * Selects a scribble as a split or merge does afterwards: quietly, only
   * while the view is visible. Resolves to whether the selection held.
   */
  selectQuietly(folder: string, id: string): Promise<boolean>;
  /** Whether the Outline is visible. */
  outlineVisible(): boolean;
  /** The selection facts behind the `scribbler.selection.*` context keys. */
  selectionFlags(): Record<string, boolean>;
  /** What the `scribbler.canUndo` context key says. */
  canUndo(): boolean;
  /**
   * The selection facts behind the `scribbler.outlineSelection.*` context
   * keys, which the outline's own keys and context menu use.
   */
  outlineSelectionFlags(): Record<string, boolean>;
  /** The facts behind the `scribbler.activeEditor*` context keys. */
  editorFlags(): { isScribble: boolean; inTrash: boolean };
  /** Replaces the clock of click detection; undefined restores it. */
  setClock(now: (() => number) | undefined): void;
  /**
   * Makes atomic writes fail for the files (by path) `fail` returns true
   * for, as a full or locked disk would; undefined restores writing.
   */
  failWrites(fail: ((path: string) => boolean) | undefined): void;
  /** Lowers the import's read limits (`IMPORT_LIMITS`); undefined resets. */
  importLimits(limits: Partial<typeof IMPORT_LIMITS> | undefined): void;
  /**
   * Drags `sources` (outline elements, or file uris as from the Explorer)
   * and drops them on `target`, through the view's drag and drop controller.
   */
  drop(
    target: OutlineElement,
    sources: OutlineElement[] | vscode.Uri[],
  ): Promise<void>;
  /** The word count status bar item. */
  statusBar(): { visible: boolean; text: string; tooltip: string };
  readonly git: {
    /** What Scribbler knows about the history of the project in `folder`. */
    state(folder: string): PlainGitState | undefined;
    /** The Save Points view, as `getChildren` and `getTreeItem` return it. */
    savePoints(): Promise<OutlineNode[]>;
    /** The changes editors opened so far, oldest first. */
    changesShown(): PlainChanges[];
    /** Makes a git subcommand fail as if it timed out, or clears that. */
    fault(subcommand: string, reason: 'timeout' | undefined): void;
    /** Waits until no git state is being read. */
    idle(): Promise<void>;
    /** Runs one tick of the project's autosave timer, now. */
    autosave(folder: string): Promise<AutosaveOutcome>;
    /** Sets how many commits the history reads, and reads it again. */
    historyLimit(folder: string, limit: number): Promise<void>;
    /** The save point status bar item, and the command a click runs. */
    statusBar(): {
      visible: boolean;
      text: string;
      tooltip: string;
      command?: string;
    };
  };
  readonly scroll: {
    /** The markers last drawn in a Scroll: title text, colour. */
    markers(uri: vscode.Uri): MarkerLook[];
    /** The folding ranges of a Scroll document. */
    folding(uri: vscode.Uri): { start: number; end: number }[];
    /** Forgets what a view was read with, as a restart with unsaved text. */
    forgetBase(uri: vscode.Uri): void;
    /** Drops the state of closed views now, not after the grace period. */
    forgetClosed(): void;
    /** Whether the file system keeps state for a view. */
    knows(uri: vscode.Uri): boolean;
    /**
     * The last changes on disk seen, as paths; for the view of `uri` the
     * files read so far, the last changes that refreshed it, how often VS
     * Code was told it changed, and whether such a change is queued.
     */
    activity(uri: vscode.Uri): {
      seen: string[];
      reads: number;
      refreshed: string[];
      changes: number;
      pending: boolean;
    };
    /** Handles a change on disk at `uri` as the file watcher would. */
    diskChanged(uri: vscode.Uri): void;
  };
  readonly links: {
    /** The normalised targets of a scribble's wikilinks, as the model has them. */
    targets(folder: string, id: string): string[];
    /** The scribbles whose wikilinks lead to a scribble, in outline order. */
    backlinks(folder: string, id: string): string[];
    /**
     * The version of a document whose link warnings were last worked out,
     * whether it got any or not, and whether it had a tab then; undefined
     * before that.
     */
    checked(uri: vscode.Uri): { version: number; shown: boolean } | undefined;
  };
  readonly review: {
    /** The CriticMarkup parts last drawn in a document, in order. */
    looks(uri: vscode.Uri): CriticLookRange[];
    /** How many times the shared mark cache scanned an open document. */
    scans(uri: vscode.Uri): number;
    /** How many times the Review view redrew. */
    refreshes(): number;
    /**
     * Runs `hook` in Accept All (and the others) on scribbles from the
     * outline after it planned and before it writes; undefined removes it.
     */
    hook(hook: (() => Promise<void>) | undefined): void;
    /**
     * Runs `hook` at each step of planning an import of a reviewed Word
     * file, with what comes next: true stops it, as Cancel does.
     */
    planHook(hook: ((step: string) => boolean) | undefined): void;
    /**
     * The Review view, as `getChildren` and `getTreeItem` return it; each
     * node's id is its element's key.
     */
    tree(): OutlineNode[];
    /** The element of a Review view node, by key, to pass to commands. */
    element(key: string): ReviewElement | undefined;
    /** The keys of the nodes selected in the Review view. */
    selection(): string[];
  };
  readonly exports: {
    /** The Exports view; each node's id is its element's key. */
    tree(): OutlineNode[];
    /** The element of an Exports view node, by key, to pass to commands. */
    element(key: string): ExportElement | undefined;
    /** The keys of the view's selected items. */
    selection(): string[];
    /**
     * Replaces what opens a file outside VS Code; undefined restores it.
     * Tests never start a program.
     */
    openers(hooks: typeof openerHooks | undefined): void;
  };
  readonly inspector: {
    /** The state last pushed to the Inspector webview. */
    state(): InspectorState;
    /** Handles a message as if the webview had sent it, checks included. */
    post(message: unknown): Promise<void>;
    /** Why each refused message was dropped, oldest first. */
    dropped(): string[];
    /** Sets the pause in typing before a synopsis draft is written. */
    setSynopsisDelay(ms: number): void;
    /** Whether VS Code has created the webview (the view was shown). */
    resolved(): boolean;
  };
}

/** The lines written to a `recordingLog`, for e2e assertions. */
export const logLines: string[] = [];

/**
 * The output channel with every line it gets also kept in `logLines`, as
 * `info: text`: tests read what a user would find there.
 */
export function recordingLog(
  channel: vscode.LogOutputChannel,
): vscode.LogOutputChannel {
  const levels = new Set(['trace', 'debug', 'info', 'warn', 'error']);
  return new Proxy(channel, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof property !== 'string' || typeof value !== 'function') {
        return value;
      }
      const method = value as (...args: unknown[]) => unknown;
      if (levels.has(property)) {
        return (message: unknown, ...rest: unknown[]) => {
          logLines.push(`${property}: ${String(message)}`);
          return method.call(target, message, ...rest);
        };
      }
      return method.bind(target);
    },
  });
}

export function createTestApi(
  parts: {
    manager: ProjectManager;
    prompter: QueuedPrompter;
    outline: OutlineView;
    inspector: InspectorView;
    statusBar: WordCountStatusBar;
    git: GitFeature;
    exports: ExportsView;
    savePoints: SavePointsProvider;
    gitStatusBar: GitStatusBar;
    composites: Composites;
    critic: CriticDecorations;
    review: ReviewView;
    github: FakeGitHub;
    undo: UndoStore;
  },
  setClock: (now: (() => number) | undefined) => void,
): TestApi {
  const {
    manager,
    prompter,
    outline,
    inspector,
    statusBar,
    git,
    exports,
    savePoints,
    gitStatusBar,
    composites,
    critic,
    review,
    github,
    undo,
  } = parts;
  const projectGit = (folder: string) => {
    const project = manager.get(vscode.Uri.file(folder).toString());
    const found = project && git.get(project);
    if (!found) {
      throw new Error(`No project in ${folder}`);
    }
    return found;
  };
  const projectIn = (folder: string): Project => {
    const project = manager.get(vscode.Uri.file(folder).toString());
    if (!project) {
      throw new Error(`No project in ${folder}`);
    }
    return project;
  };
  const idle = async () => {
    // Model reloads start git refreshes, and git writes reload the model.
    for (let round = 0; round < 2; round++) {
      await manager.idle();
      await git.idle();
    }
  };
  const { provider } = outline;
  const changes = { all: 0, words: 0 };
  manager.onDidChange(() => changes.all++);
  manager.onDidChangeWords(() => changes.words++);
  const plainTree = async (element?: OutlineElement): Promise<OutlineNode[]> =>
    Promise.all(
      provider.getChildren(element).map(async (child) => {
        const item = provider.getTreeItem(child);
        const node: OutlineNode = {
          id: child.kind === 'scribble' ? child.nodeId : child.key,
          kind: child.kind,
          label: labelText(item.label),
          collapsible: collapsible(item.collapsibleState),
          children: await plainTree(child),
        };
        if (child.kind === 'section') {
          node.id = child.sectionId;
        }
        if (typeof item.description === 'string') {
          node.description = item.description;
        }
        if (item.tooltip instanceof vscode.MarkdownString) {
          node.tooltip = item.tooltip.value;
        } else if (typeof item.tooltip === 'string') {
          node.tooltip = item.tooltip;
        }
        if (item.accessibilityInformation) {
          node.ariaLabel = item.accessibilityInformation.label;
        }
        if (item.iconPath instanceof vscode.ThemeIcon) {
          node.icon = item.iconPath.id;
          if (item.iconPath.color) {
            node.iconColor = item.iconPath.color.id;
          }
        }
        if (item.contextValue) {
          node.contextValue = item.contextValue;
        }
        if (item.resourceUri) {
          node.resourceUri = item.resourceUri.fsPath;
        }
        if (item.command) {
          node.command = item.command.command;
        }
        return node;
      }),
    );
  let compiles = 0;
  exportHooks.compiled = () => {
    compiles += 1;
  };
  return {
    prompter,
    github,
    openedFolders,
    messages: shownMessages,
    pressMessageButton,
    lastExport: () =>
      exportOutcomes.last && structuredClone(exportOutcomes.last),
    wordReview: () => ({ ...wordReviewShown }),
    log: () => [...logLines],
    exportHook: (hook) => {
      exportHooks.afterSnapshot = hook;
    },
    compiles: () => compiles,
    linkHook: (hook) => {
      linkHooks.beforeApply = hook;
    },
    fonts: (hooks) => {
      delete fontHooks.fetch;
      delete fontHooks.userFolder;
      delete fontHooks.systemFolders;
      Object.assign(fontHooks, hooks);
    },
    extensions: (hooks) => {
      delete extensionHooks.installed;
      delete extensionHooks.install;
      Object.assign(extensionHooks, hooks);
    },
    installFont,
    fontInstalled,
    writingSetupSettings: possibleSettings,
    resetFontOffers,
    idle,
    changes: () => ({ ...changes }),
    projects: () => manager.list().map(plainProject),
    outline: () => plainTree(),
    element: (folder, id) => {
      const project = manager.get(vscode.Uri.file(folder).toString());
      if (!project?.manifest) {
        return undefined;
      }
      return project.section(id)
        ? provider.sectionElement(project, id)
        : provider.scribbleElement(project, id);
    },
    unlistedFile: (folder, sectionId, fileName) => {
      const project = manager.get(vscode.Uri.file(folder).toString());
      return project
        ? provider.unlistedFileElement(project, sectionId, fileName)
        : undefined;
    },
    selection: () => outline.selection.map((element) => element.key),
    setClock,
    failWrites: (fail) => {
      writeFaults.check = fail && ((uri) => fail(uri.fsPath));
    },
    importLimits: (limits) => {
      readLimits.current = { ...IMPORT_LIMITS, ...limits };
    },
    statusBar: () => {
      const { tooltip } = statusBar.item;
      return {
        visible: statusBar.visible,
        text: statusBar.item.text,
        tooltip:
          tooltip instanceof vscode.MarkdownString
            ? tooltip.value
            : (tooltip ?? ''),
      };
    },
    git: {
      state: (folder) => {
        const project = manager.get(vscode.Uri.file(folder).toString());
        const state = project && git.get(project)?.state;
        if (!state) {
          return undefined;
        }
        const plain: PlainGitState = {
          kind: state.kind,
          autosave: project.manifest?.git.autosave ?? true,
          changes: state.changes,
          pending: (state.history?.pending ?? []).map((entry) => entry.sha),
          entries: (state.history?.entries ?? []).map((entry) => ({
            name: entry.name,
            kind: entry.kind,
            autosaves: entry.autosaves.length,
          })),
        };
        if (state.blocked) {
          plain.blocked = state.blocked.reason;
        }
        if (state.history?.lastSavePoint) {
          plain.lastSavePoint = state.history.lastSavePoint.name;
        }
        return plain;
      },
      savePoints: async () => {
        await savePoints.settled();
        return plainSavePoints(savePoints);
      },
      fault: (subcommand, reason) => {
        if (reason) {
          gitFaults.set(subcommand, reason);
        } else {
          gitFaults.delete(subcommand);
        }
      },
      changesShown: () =>
        shownChanges.map(({ title, files }) => ({
          title,
          files: files.map((file) => ({
            label: file.label,
            original: file.original.toString(),
            modified: file.modified.toString(),
          })),
        })),
      idle,
      autosave: (folder) => projectGit(folder).autosaveNow(),
      historyLimit: async (folder, limit) => {
        const found = projectGit(folder);
        found.core.historyLimit = limit;
        await git.refresh(found);
      },
      statusBar: () => {
        gitStatusBar.update();
        const { tooltip } = gitStatusBar.item;
        return {
          visible: gitStatusBar.visible,
          text: gitStatusBar.item.text,
          command:
            typeof gitStatusBar.item.command === 'object'
              ? gitStatusBar.item.command.command
              : gitStatusBar.item.command,
          tooltip:
            tooltip instanceof vscode.MarkdownString
              ? tooltip.value
              : (tooltip ?? ''),
        };
      },
    },
    scroll: {
      markers: (uri) => composites.decorations.looks(uri),
      forgetBase: (uri) => composites.files.forgetBase(uri),
      forgetClosed: () => composites.files.forgetClosed(),
      knows: (uri) => composites.files.knows(uri),
      activity: (uri) => composites.files.activityOf(uri),
      diskChanged: (uri) => composites.files.diskChanged(uri),
      folding: (uri) => {
        const document = vscode.workspace.textDocuments.find(
          (candidate) => candidate.uri.toString() === uri.toString(),
        );
        return document
          ? composites.decorations
              .foldingRanges(document)
              .map(({ start, end }) => ({ start, end }))
          : [];
      },
    },
    links: {
      targets: (folder, id) => [
        ...(projectIn(folder).scribbles.get(id)?.links ?? []),
      ],
      backlinks: (folder, id) => projectIn(folder).backlinks(id),
      checked: (uri) => {
        const check = linkChecks.get(fileKey(uri));
        return check && { ...check };
      },
    },
    review: {
      looks: (uri) => critic.looks(uri).map((look) => ({ ...look })),
      scans: (uri) => {
        const document = vscode.workspace.textDocuments.find(
          (candidate) => fileKey(candidate.uri) === fileKey(uri),
        );
        return document ? markCache.scansOf(document) : 0;
      },
      hook: (hook) => {
        reviewHooks.beforeApply = hook;
      },
      planHook: (hook) => {
        reviewHooks.planStep = hook;
      },
      tree: () => plainTreeOf(review.provider),
      refreshes: () => review.provider.refreshes,
      element: (key) => review.provider.byKey(key),
      selection: () => review.treeView.selection.map(({ key }) => key),
    },
    exports: {
      tree: () => plainTreeOf(exports.provider),
      element: (key) =>
        manager
          .list()
          .flatMap((project) => exports.provider.filesOf(project))
          .find((element) => element.key === key),
      selection: () => exports.treeView.selection.map(({ key }) => key),
      openers: (hooks) => {
        delete openerHooks.external;
        delete openerHooks.word;
        Object.assign(openerHooks, hooks);
      },
    },
    inspector: {
      state: () => structuredClone(inspector.state),
      post: (message) => inspector.handle(message),
      dropped: () => [...inspector.dropped],
      setSynopsisDelay: (ms) => {
        inspector.synopsisDelayMs = ms;
      },
      resolved: () => inspector.resolved,
    },
    select: async (folder, id) => {
      const project = manager.get(vscode.Uri.file(folder).toString());
      if (!project) {
        throw new Error(`No project in ${folder}`);
      }
      if (project.section(id)) {
        await outline.selectElement(provider.sectionElement(project, id), {
          reveal: true,
        });
        return;
      }
      await outline.select(project, id, { reveal: true });
    },
    selectMany: (items) => {
      outline.setSelectionForTest(
        items.map(([folder, id]) => {
          const project = manager.get(vscode.Uri.file(folder).toString());
          if (!project) {
            throw new Error(`No project in ${folder}`);
          }
          return project.section(id)
            ? provider.sectionElement(project, id)
            : provider.scribbleElement(project, id);
        }),
      );
      inspector.update();
    },
    selectQuietly: async (folder, id) => {
      const project = manager.get(vscode.Uri.file(folder).toString());
      if (!project) {
        throw new Error(`No project in ${folder}`);
      }
      return outline.select(project, id).catch(() => false);
    },
    outlineVisible: () => outline.treeView.visible,
    selectionFlags: () => ({ ...outline.selectionFlags() }),
    canUndo: () => canUndo(manager, undo),
    outlineSelectionFlags: () => ({ ...outline.outlineSelectionFlags() }),
    editorFlags: () => activeEditorFlags(manager),
    drop: async (target, sources) => {
      const dataTransfer = new vscode.DataTransfer();
      const uris = sources.filter((source) => source instanceof vscode.Uri);
      if (uris.length > 0) {
        dataTransfer.set(
          'text/uri-list',
          new vscode.DataTransferItem(
            uris.map((uri) => uri.toString()).join('\r\n'),
          ),
        );
      } else {
        outline.dragAndDrop.handleDrag(
          sources as OutlineElement[],
          dataTransfer,
        );
      }
      await outline.dragAndDrop.handleDrop(target, dataTransfer);
    },
  };
}

/** The Save Points view as plain data, tooltips resolved. */
async function plainSavePoints(
  provider: SavePointsProvider,
  element?: SavePointElement,
): Promise<OutlineNode[]> {
  return Promise.all(
    provider.getChildren(element).map(async (child) => {
      const item = await provider.resolveTreeItem(
        provider.getTreeItem(child),
        child,
      );
      const node: OutlineNode = {
        id: child.key,
        kind: child.kind,
        label: labelText(item.label),
        collapsible: collapsible(item.collapsibleState),
        children: await plainSavePoints(provider, child),
      };
      if (typeof item.description === 'string') {
        node.description = item.description;
      }
      if (item.tooltip instanceof vscode.MarkdownString) {
        node.tooltip = item.tooltip.value;
      } else if (typeof item.tooltip === 'string') {
        node.tooltip = item.tooltip;
      }
      if (item.iconPath instanceof vscode.ThemeIcon) {
        node.icon = item.iconPath.id;
        if (item.iconPath.color) {
          node.iconColor = item.iconPath.color.id;
        }
      }
      if (item.contextValue) {
        node.contextValue = item.contextValue;
      }
      if (item.command) {
        node.command = item.command.command;
      }
      return node;
    }),
  );
}

/** The Review view as plain data. */
function plainTreeOf<T extends { key: string; kind: string }>(
  provider: {
    getChildren(element?: T): T[];
    getTreeItem(element: T): vscode.TreeItem;
  },
  element?: T,
): OutlineNode[] {
  return provider.getChildren(element).map((child) => {
    const item = provider.getTreeItem(child);
    const node: OutlineNode = {
      id: child.key,
      kind: child.kind,
      label: labelText(item.label),
      collapsible: collapsible(item.collapsibleState),
      children: plainTreeOf(provider, child),
    };
    if (typeof item.description === 'string') {
      node.description = item.description;
    }
    if (item.tooltip instanceof vscode.MarkdownString) {
      node.tooltip = item.tooltip.value;
    }
    if (item.accessibilityInformation) {
      node.ariaLabel = item.accessibilityInformation.label;
    }
    if (item.iconPath instanceof vscode.ThemeIcon) {
      node.icon = item.iconPath.id;
      if (item.iconPath.color) {
        node.iconColor = item.iconPath.color.id;
      }
    }
    if (item.contextValue) {
      node.contextValue = item.contextValue;
    }
    if (item.command) {
      node.command = item.command.command;
    }
    return node;
  });
}

function labelText(label: string | vscode.TreeItemLabel | undefined): string {
  return typeof label === 'string' ? label : (label?.label ?? '');
}

function collapsible(
  state: vscode.TreeItemCollapsibleState | undefined,
): OutlineNode['collapsible'] {
  switch (state) {
    case vscode.TreeItemCollapsibleState.Collapsed:
      return 'collapsed';
    case vscode.TreeItemCollapsibleState.Expanded:
      return 'expanded';
    default:
      return 'none';
  }
}

export function plainProject(project: Project): PlainProject {
  const plainNode = (node: ScribbleNode): PlainNode => {
    const scribble = project.scribbles.get(node.id);
    return {
      id: node.id,
      file: node.file,
      title: scribble?.title ?? '',
      words: scribble?.words ?? 0,
      exists: scribble?.exists ?? false,
      children: (node.children ?? []).map(plainNode),
    };
  };
  return {
    folder: project.folder.uri.fsPath,
    title: project.title,
    errors: project.errors.map((error) => ({ ...error })),
    sections: (project.manifest?.sections ?? []).map((section) => ({
      id: section.id,
      title: section.title,
      folder: section.folder,
      files: [...(project.folderFiles.get(section.id) ?? [])],
      children: section.children.map(plainNode),
    })),
  };
}
