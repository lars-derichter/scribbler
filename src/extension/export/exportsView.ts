import * as vscode from 'vscode';
import {
  type ExportFile,
  exportKind,
  isHiddenExport,
  sortExports,
} from '../../core/exportFiles';
import { EXPORTS_FOLDER } from '../../core/exportPaths';
import { formatDate } from '../../core/git/history';
import { baseName, isInside } from '../fsUtil';
import { escapeMarkdown } from '../outline/outlineProvider';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import { sameFile } from '../openDocuments';

export const EXPORTS_VIEW = 'scribbler.exports';

/** The command an item runs when clicked. */
export const OPEN_EXPORT_COMMAND = 'scribbler.openExport';

/** A burst of file events (pandoc writing, a folder deleted) is one read. */
const REFRESH_DELAY_MS = 100;

/** Folders inside `exports/` deeper than this are not listed. */
const MAX_DEPTH = 5;

/** More files than this are not listed. */
const MAX_FILES = 500;

interface Base {
  key: string;
  projectKey: string;
}

export type ExportElement =
  | (Base & { kind: 'project' })
  | (Base & { kind: 'file'; uri: vscode.Uri; path: string; time: number });

/** The file a command's argument stands for, when it is one of the view. */
export function exportElementUri(value: unknown): vscode.Uri | undefined {
  const element = value as Partial<ExportElement> | null | undefined;
  return typeof element === 'object' &&
    element !== null &&
    element.kind === 'file' &&
    element.key?.startsWith('exports|')
    ? element.uri
    : undefined;
}

/**
 * The Exports view: the files in each project's exports folder, newest
 * first. It lists what is on disk, so a file made by pandoc, put there by
 * hand or deleted elsewhere shows up or goes by itself.
 */
export class ExportsProvider
  implements vscode.TreeDataProvider<ExportElement>, vscode.Disposable
{
  private readonly emitter = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  /** The files of each project, by project key. */
  private readonly files = new Map<string, ExportElement[]>();
  private readonly subscriptions: vscode.Disposable[];
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly manager: ProjectManager) {
    const watcher = vscode.workspace.createFileSystemWatcher(
      `**/{${EXPORTS_FOLDER},${EXPORTS_FOLDER}/**}`,
    );
    const changed = (uri: vscode.Uri) => {
      const project = manager.projectFor(uri);
      if (project && isInside(uri, exportsFolder(project))) {
        this.schedule(project);
      }
    };
    this.subscriptions = [
      watcher,
      watcher.onDidCreate(changed),
      watcher.onDidChange(changed),
      watcher.onDidDelete(changed),
      // Projects that came or went, and a section that takes the folder.
      manager.onDidChange((project) => {
        for (const each of project ? [project] : manager.list()) {
          this.schedule(each);
        }
        if (!project) {
          this.emitter.fire(undefined);
        }
      }),
    ];
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    vscode.Disposable.from(...this.subscriptions).dispose();
    this.emitter.dispose();
  }

  private schedule(project: Project): void {
    clearTimeout(this.timers.get(project.key));
    this.timers.set(
      project.key,
      setTimeout(() => {
        this.timers.delete(project.key);
        void this.refresh(project);
      }, REFRESH_DELAY_MS),
    );
  }

  /** Reads the exports folder again; redraws when it changed. */
  async refresh(project: Project): Promise<void> {
    const taken = project.manifest?.sections.some(
      (section) => section.folder.toLowerCase() === EXPORTS_FOLDER,
    );
    const found: ExportFile[] = [];
    if (!taken) {
      await collect(exportsFolder(project), '', found, 0);
    }
    const before = this.files.get(project.key) ?? [];
    const known = new Map(before.map((element) => [element.key, element]));
    const after = sortExports(found).map(({ path, time }): ExportElement => {
      const key = `exports|${project.key}|${path}`;
      const element = known.get(key);
      return element?.kind === 'file' && element.time === time
        ? element
        : {
            kind: 'file',
            key,
            projectKey: project.key,
            uri: vscode.Uri.joinPath(
              exportsFolder(project),
              ...path.split('/'),
            ),
            path,
            time,
          };
    });
    if (
      after.length === before.length &&
      after.every((element, index) => element === before[index])
    ) {
      return;
    }
    this.files.set(project.key, after);
    this.emitter.fire(undefined);
  }

  /** The element of the file at `uri`, after reading its folder again. */
  async elementOf(
    project: Project,
    uri: vscode.Uri,
  ): Promise<ExportElement | undefined> {
    await this.refresh(project);
    return this.filesOf(project).find(
      (element) => element.kind === 'file' && sameFile(element.uri, uri),
    );
  }

  /** The files of a project, newest first, as last read. */
  filesOf(project: Project): ExportElement[] {
    return this.files.get(project.key) ?? [];
  }

  getChildren(element?: ExportElement): ExportElement[] {
    if (element) {
      const project = this.manager.get(element.projectKey);
      return project && element.kind === 'project' ? this.filesOf(project) : [];
    }
    const projects = this.manager.list();
    if (projects.length === 1) {
      return this.filesOf(projects[0] as Project);
    }
    return projects
      .filter((project) => this.filesOf(project).length > 0)
      .map((project) => projectElement(project.key));
  }

  getParent(element: ExportElement): ExportElement | undefined {
    return element.kind === 'file' && this.manager.list().length > 1
      ? projectElement(element.projectKey)
      : undefined;
  }

  getTreeItem(element: ExportElement): vscode.TreeItem {
    if (element.kind === 'project') {
      const item = new vscode.TreeItem(
        this.manager.get(element.projectKey)?.title ?? '',
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.id = element.key;
      item.iconPath = new vscode.ThemeIcon('book');
      item.contextValue = 'exportProject';
      return item;
    }
    const kind = exportKind(element.path);
    const name = baseName(element.uri);
    const folder = element.path.slice(0, -name.length);
    const when = formatDate(element.time, vscode.env.language);
    const item = new vscode.TreeItem(
      name,
      vscode.TreeItemCollapsibleState.None,
    );
    item.id = element.key;
    item.description = folder === '' ? when : `${folder} · ${when}`;
    item.iconPath = new vscode.ThemeIcon(kind.icon);
    item.contextValue = `export ${kind.id}`;
    item.tooltip = new vscode.MarkdownString(
      `**${escapeMarkdown(name)}**\n\n${kind.name} in ${escapeMarkdown(`${EXPORTS_FOLDER}/${folder}`)}, written ${escapeMarkdown(when)}`,
    );
    item.accessibilityInformation = {
      label: [name, kind.name, folder, when]
        .filter((part) => part !== '')
        .join(', '),
    };
    item.command = {
      command: OPEN_EXPORT_COMMAND,
      title: 'Open',
      arguments: [element],
    };
    return item;
  }
}

/** Equal by key: the view goes by `TreeItem.id`. */
function projectElement(projectKey: string): ExportElement {
  return { kind: 'project', key: `exports|${projectKey}`, projectKey };
}

function exportsFolder(project: Project): vscode.Uri {
  return vscode.Uri.joinPath(project.folder.uri, EXPORTS_FOLDER);
}

/**
 * Adds the files below `folder` to `found`. Hidden files and folders are
 * left out (see `isHiddenExport`), and so is a linked folder, which could
 * lead anywhere, or in a circle.
 */
async function collect(
  folder: vscode.Uri,
  prefix: string,
  found: ExportFile[],
  depth: number,
): Promise<void> {
  const entries = await vscode.workspace.fs.readDirectory(folder).then(
    (read) => read,
    () => [],
  );
  for (const [name, type] of entries) {
    if (isHiddenExport(name) || found.length >= MAX_FILES) {
      continue;
    }
    const uri = vscode.Uri.joinPath(folder, name);
    if (type === vscode.FileType.Directory) {
      if (depth < MAX_DEPTH) {
        await collect(uri, `${prefix}${name}/`, found, depth + 1);
      }
    } else if (type & vscode.FileType.File) {
      const stat = await vscode.workspace.fs.stat(uri).then(
        (read) => read,
        () => undefined,
      );
      if (stat) {
        found.push({ path: `${prefix}${name}`, time: stat.mtime });
      }
    }
  }
}

/** The Exports view, for commands and messages. */
export class ExportsView implements vscode.Disposable {
  readonly provider: ExportsProvider;
  readonly treeView: vscode.TreeView<ExportElement>;

  constructor(manager: ProjectManager) {
    this.provider = new ExportsProvider(manager);
    this.treeView = vscode.window.createTreeView(EXPORTS_VIEW, {
      treeDataProvider: this.provider,
    });
  }

  dispose(): void {
    this.treeView.dispose();
    this.provider.dispose();
  }

  /** Opens the view with the file at `uri` selected. */
  async show(project: Project, uri: vscode.Uri): Promise<void> {
    const element = await this.provider.elementOf(project, uri);
    if (element) {
      await this.treeView.reveal(element, { select: true, focus: true });
    } else {
      await vscode.commands.executeCommand(`${EXPORTS_VIEW}.focus`);
    }
  }
}
