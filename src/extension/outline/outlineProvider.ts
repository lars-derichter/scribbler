import * as vscode from 'vscode';
import {
  DEFAULT_STATUS_ICON,
  type ScribbleNode,
  type Section,
} from '../../core/manifest';
import { exclusionPhrase, sourcePhrase, unknownIds } from '../../core/metadata';
import {
  countedSections,
  type DescriptionInput,
  formatPercent,
  formatWords,
  progress,
  scribbleAccessibleLabel,
  scribbleDescription,
  sectionDescription,
} from '../../core/words';
import {
  MANIFEST_FILE,
  type Project,
  type ScribbleFile,
} from '../project/project';
import type { ProjectManager } from '../project/projectManager';

interface Base {
  /** Stable across refreshes; also the TreeItem id. */
  key: string;
  projectKey: string;
}

export type ProjectElement = Base & { kind: 'project' };
export type SectionElement = Base & { kind: 'section'; sectionId: string };
export type ScribbleElement = Base & { kind: 'scribble'; nodeId: string };
export type ErrorElement = Base & { kind: 'error' };
export type UnlistedElement = Base & { kind: 'unlisted'; sectionId: string };
export type UnlistedFileElement = Base & {
  kind: 'unlistedFile';
  sectionId: string;
  fileName: string;
};

export type OutlineElement =
  | ProjectElement
  | SectionElement
  | ScribbleElement
  | ErrorElement
  | UnlistedElement
  | UnlistedFileElement;

/** Shows the projects' sections and scribbles. */
export class OutlineProvider
  implements vscode.TreeDataProvider<OutlineElement>, vscode.Disposable
{
  private readonly emitter = new vscode.EventEmitter<
    OutlineElement | OutlineElement[] | undefined
  >();
  readonly onDidChangeTreeData = this.emitter.event;
  /** Elements by key, so the same item is always the same object. */
  private readonly elements = new Map<string, OutlineElement>();
  private readonly subscription: vscode.Disposable;

  constructor(private readonly manager: ProjectManager) {
    this.subscription = vscode.Disposable.from(
      manager.onDidChange(() => this.refresh()),
      manager.onDidChangeWords(({ project, nodeId }) =>
        this.refreshCounts(project, nodeId),
      ),
    );
  }

  dispose(): void {
    this.subscription.dispose();
    this.emitter.dispose();
  }

  refresh(): void {
    this.emitter.fire(undefined);
  }

  /**
   * Redraws the items whose counts include a scribble's words: the
   * scribble, its ancestors and its section.
   */
  private refreshCounts(project: Project, nodeId: string): void {
    const location = project.locate(nodeId);
    if (!location) {
      return;
    }
    this.emitter.fire([
      this.sectionElement(project, location.sectionId),
      ...location.path.map((node) => this.scribbleElement(project, node.id)),
    ]);
  }

  // -------------------------------------------------------------------------
  // Elements

  projectElement(project: Project): ProjectElement {
    return this.cached({
      kind: 'project',
      key: `${project.key}|project`,
      projectKey: project.key,
    });
  }

  sectionElement(project: Project, sectionId: string): SectionElement {
    return this.cached({
      kind: 'section',
      key: `${project.key}|section|${sectionId}`,
      projectKey: project.key,
      sectionId,
    });
  }

  scribbleElement(project: Project, nodeId: string): ScribbleElement {
    return this.cached({
      kind: 'scribble',
      key: `${project.key}|scribble|${nodeId}`,
      projectKey: project.key,
      nodeId,
    });
  }

  unlistedElement(project: Project, sectionId: string): UnlistedElement {
    return this.cached({
      kind: 'unlisted',
      key: `${project.key}|unlisted|${sectionId}`,
      projectKey: project.key,
      sectionId,
    });
  }

  unlistedFileElement(
    project: Project,
    sectionId: string,
    fileName: string,
  ): UnlistedFileElement {
    return this.cached({
      kind: 'unlistedFile',
      key: `${project.key}|unlisted|${sectionId}|${fileName}`,
      projectKey: project.key,
      sectionId,
      fileName,
    });
  }

  private errorElement(project: Project): ErrorElement {
    return this.cached({
      kind: 'error',
      key: `${project.key}|error`,
      projectKey: project.key,
    });
  }

  private cached<T extends OutlineElement>(element: T): T {
    const known = this.elements.get(element.key);
    if (known) {
      return known as T;
    }
    this.elements.set(element.key, element);
    return element;
  }

  project(element: OutlineElement): Project | undefined {
    return this.manager.get(element.projectKey);
  }

  /** True while the element is still in the outline. */
  exists(element: OutlineElement): boolean {
    const project = this.project(element);
    if (!project) {
      return false;
    }
    switch (element.kind) {
      case 'project':
        return true;
      case 'error':
        return !project.manifest;
      case 'section':
        return !!project.section(element.sectionId);
      case 'scribble':
        return project.scribbles.has(element.nodeId);
      case 'unlisted':
        return project.unlisted(element.sectionId).length > 0;
      case 'unlistedFile':
        return project.unlisted(element.sectionId).includes(element.fileName);
    }
  }

  // -------------------------------------------------------------------------
  // TreeDataProvider

  getChildren(element?: OutlineElement): OutlineElement[] {
    if (!element) {
      const projects = this.manager.list();
      if (projects.length === 1) {
        return this.projectChildren(projects[0] as Project);
      }
      return projects.map((project) => this.projectElement(project));
    }
    const project = this.project(element);
    if (!project) {
      return [];
    }
    switch (element.kind) {
      case 'project':
        return this.projectChildren(project);
      case 'section': {
        const section = project.section(element.sectionId);
        const children = this.nodeElements(project, section?.children ?? []);
        if (project.unlisted(element.sectionId).length > 0) {
          children.push(this.unlistedElement(project, element.sectionId));
        }
        return children;
      }
      case 'unlisted':
        return project
          .unlisted(element.sectionId)
          .map((name) =>
            this.unlistedFileElement(project, element.sectionId, name),
          );
      case 'scribble': {
        const location = project.locate(element.nodeId);
        return this.nodeElements(project, location?.node.children ?? []);
      }
      default:
        return [];
    }
  }

  private projectChildren(project: Project): OutlineElement[] {
    const children: OutlineElement[] = [];
    if (project.errors.length > 0) {
      children.push(this.errorElement(project));
    }
    for (const section of project.manifest?.sections ?? []) {
      children.push(this.sectionElement(project, section.id));
    }
    return children;
  }

  private nodeElements(
    project: Project,
    nodes: readonly ScribbleNode[],
  ): OutlineElement[] {
    return nodes.map((node) => this.scribbleElement(project, node.id));
  }

  getParent(element: OutlineElement): OutlineElement | undefined {
    const project = this.project(element);
    if (!project) {
      return undefined;
    }
    const root =
      this.manager.list().length > 1 ? this.projectElement(project) : undefined;
    switch (element.kind) {
      case 'project':
        return undefined;
      case 'section':
      case 'error':
        return root;
      case 'unlisted':
        return this.sectionElement(project, element.sectionId);
      case 'unlistedFile':
        return this.unlistedElement(project, element.sectionId);
      case 'scribble': {
        const location = project.locate(element.nodeId);
        if (!location) {
          return undefined;
        }
        return location.parentId === null
          ? this.sectionElement(project, location.sectionId)
          : this.scribbleElement(project, location.parentId);
      }
    }
  }

  getTreeItem(element: OutlineElement): vscode.TreeItem {
    const project = this.project(element);
    if (!project) {
      return new vscode.TreeItem('');
    }
    switch (element.kind) {
      case 'project':
        return this.projectItem(project, element);
      case 'section':
        return this.sectionItem(project, element);
      case 'scribble':
        return this.scribbleItem(project, element);
      case 'error':
        return this.errorItem(project, element);
      case 'unlisted':
        return this.unlistedItem(project, element);
      case 'unlistedFile':
        return this.unlistedFileItem(project, element);
    }
  }

  private unlistedItem(project: Project, element: UnlistedElement) {
    const count = project.unlisted(element.sectionId).length;
    const item = new vscode.TreeItem(
      'Unlisted files',
      vscode.TreeItemCollapsibleState.Expanded,
    );
    item.id = element.key;
    item.iconPath = new vscode.ThemeIcon('question');
    item.description = String(count);
    item.tooltip = new vscode.MarkdownString(
      'Markdown files in this section’s folder that are not in the outline. Add them with the + button.',
    );
    item.contextValue = 'unlisted';
    return item;
  }

  private unlistedFileItem(project: Project, element: UnlistedFileElement) {
    const section = project.section(element.sectionId);
    const item = new vscode.TreeItem(element.fileName);
    item.id = element.key;
    if (section) {
      item.resourceUri = project.fileUri(section, element.fileName);
      item.command = {
        command: 'vscode.open',
        title: 'Open File',
        arguments: [item.resourceUri],
      };
    }
    item.iconPath = new vscode.ThemeIcon('file');
    item.tooltip = new vscode.MarkdownString(
      `${escapeMarkdown(`${section?.folder ?? ''}/${element.fileName}`)}\n\nNot in the project yet. Use **Add to Project** to add it at the end of this section.`,
    );
    item.contextValue = 'unlistedFile';
    return item;
  }

  private projectItem(project: Project, element: ProjectElement) {
    const item = new vscode.TreeItem(
      project.title,
      vscode.TreeItemCollapsibleState.Expanded,
    );
    item.id = element.key;
    item.iconPath = new vscode.ThemeIcon('book');
    if (project.title !== project.folder.name) {
      item.description = project.folder.name;
    }
    item.tooltip = new vscode.MarkdownString()
      .appendMarkdown(`**${escapeMarkdown(project.title)}**\n\n`)
      .appendMarkdown(escapeMarkdown(project.folder.uri.fsPath));
    item.contextValue = 'project';
    return item;
  }

  private sectionItem(project: Project, element: SectionElement) {
    const section = project.section(element.sectionId) as Section;
    const trash = section.kind === 'trash';
    const item = new vscode.TreeItem(
      section.title,
      trash
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.Expanded,
    );
    item.id = element.key;
    item.iconPath = new vscode.ThemeIcon(trash ? 'trash' : 'folder');
    const count = countNodes(section.children);
    const total = project.wordTotals().sections.get(section.id) ?? 0;
    const counted =
      !trash &&
      project.manifest !== undefined &&
      countedSections(project.manifest).includes(section);
    item.description = sectionDescription(total, vscode.env.language);
    item.tooltip = new vscode.MarkdownString()
      .appendMarkdown(`**${escapeMarkdown(section.title)}**\n\n`)
      .appendMarkdown(
        escapeMarkdown(
          `${section.folder}/ · ${count} scribble${count === 1 ? '' : 's'} · ${formatWords(total, vscode.env.language)}${counted ? ' · in the word count' : ''}`,
        ),
      );
    item.contextValue = trash
      ? 'section trash'
      : counted
        ? 'section counted'
        : 'section';
    return item;
  }

  private scribbleItem(project: Project, element: ScribbleElement) {
    const location = project.locate(element.nodeId);
    const scribble = project.scribbles.get(element.nodeId);
    const hasChildren = (location?.node.children?.length ?? 0) > 0;
    const item = new vscode.TreeItem(
      scribble?.title ?? location?.node.file ?? element.nodeId,
      hasChildren
        ? vscode.TreeItemCollapsibleState.Expanded
        : vscode.TreeItemCollapsibleState.None,
    );
    item.id = element.key;
    const trashed =
      project.section(location?.sectionId ?? '')?.kind === 'trash';
    const missing = scribble?.exists === false;
    item.contextValue = `scribble${trashed ? ' trashed' : ''}${missing ? ' missing' : ''}`;
    if (!scribble || !location) {
      return item;
    }
    if (missing) {
      const section = project.section(location.sectionId);
      const path = `${section ? `${section.folder}/` : ''}${scribble.fileName}`;
      item.iconPath = new vscode.ThemeIcon(
        'warning',
        new vscode.ThemeColor('list.warningForeground'),
      );
      item.description = 'missing';
      item.accessibilityInformation = {
        label: scribbleAccessibleLabel(
          { title: scribble.title, words: 0, missing: true },
          vscode.env.language,
        ),
      };
      item.tooltip = new vscode.MarkdownString(
        `**${escapeMarkdown(scribble.title)}**\n\nThe file ${escapeMarkdown(path)} is missing. It may have been renamed, moved or deleted outside Scribbler. Use **Locate File…** to point the scribble to it, or **Remove from Project** to take it out of the project without deleting anything: if the file turns up again, it stays on disk as an unlisted file.`,
      );
      item.command = {
        command: 'scribbler.openScribble',
        title: 'Open Scribble',
        arguments: [element],
      };
      return item;
    }
    item.resourceUri = scribble.uri;
    item.command = {
      command: 'scribbler.openScribble',
      title: 'Open Scribble',
      arguments: [element],
    };
    const look = scribbleLook(project, scribble);
    item.iconPath = look.icon;
    const description: DescriptionInput = {
      words: scribble.words,
      excluded: look.excluded,
    };
    if (scribble.meta.target !== undefined) {
      description.target = scribble.meta.target;
    }
    if (hasChildren) {
      description.total =
        project.wordTotals().nodes.get(scribble.id) ?? scribble.words;
    }
    item.description = scribbleDescription(description, vscode.env.language);
    item.accessibilityInformation = {
      label: scribbleAccessibleLabel(
        { ...description, title: scribble.title, ...look.names },
        vscode.env.language,
      ),
    };
    item.tooltip = scribbleTooltip(project, scribble);
    return item;
  }

  private errorItem(project: Project, element: ErrorElement) {
    const [first] = project.errors;
    const item = new vscode.TreeItem(`${MANIFEST_FILE} has errors`);
    item.id = element.key;
    item.iconPath = new vscode.ThemeIcon(
      'error',
      new vscode.ThemeColor('problemsErrorIcon.foreground'),
    );
    item.description = first?.message;
    item.tooltip = new vscode.MarkdownString()
      .appendMarkdown(
        project.errors
          .map((error) => escapeMarkdown(error.message))
          .join('\n\n'),
      )
      .appendMarkdown(
        project.manifest
          ? '\n\n*The outline shows the last valid version.*'
          : '',
      );
    item.command = {
      command: 'scribbler.openManifest',
      title: 'Open scribbler.yaml',
      arguments: [element],
    };
    item.contextValue = 'manifestError';
    return item;
  }
}

/**
 * A scribble's icon: its status's codicon, tinted with its label's colour,
 * or dimmed when it is excluded from export. Uses the cascaded values.
 */
export function scribbleLook(
  project: Project,
  scribble: ScribbleFile,
): {
  icon: vscode.ThemeIcon;
  excluded: boolean;
  /** The status and label as words, for screen readers. */
  names: { status?: string; label?: string };
} {
  const manifest = project.manifest;
  const resolved = project.resolve(scribble.id);
  const status = manifest?.statuses.find(
    (candidate) => candidate.id === resolved?.status.value,
  );
  const label = manifest?.labels.find(
    (candidate) => candidate.id === resolved?.label.value,
  );
  const excluded = resolved?.exported === false;
  const color = excluded
    ? new vscode.ThemeColor('disabledForeground')
    : label && new vscode.ThemeColor(label.color);
  const names: { status?: string; label?: string } = {};
  if (status) {
    names.status = status.label;
  }
  if (label) {
    names.label = label.label;
  }
  return {
    icon: new vscode.ThemeIcon(status?.icon ?? DEFAULT_STATUS_ICON, color),
    excluded,
    names,
  };
}

/** Title, synopsis, metadata with its sources, words and file path. */
function scribbleTooltip(
  project: Project,
  scribble: ScribbleFile,
): vscode.MarkdownString {
  const manifest = project.manifest;
  const resolved = project.resolve(scribble.id);
  const name = (id: string) =>
    `*${escapeMarkdown(project.scribbles.get(id)?.title ?? id)}*`;
  const tooltip = new vscode.MarkdownString();
  tooltip.supportThemeIcons = true;
  tooltip.supportHtml = true;
  tooltip.appendMarkdown(`**${escapeMarkdown(scribble.title)}**\n\n`);
  const synopsis = scribble.meta.synopsis?.trim();
  if (synopsis) {
    tooltip.appendMarkdown(
      `${synopsis
        .split(/\r?\n/)
        .map((line) => `> ${escapeMarkdown(line)}`)
        .join('\n')}\n\n`,
    );
  }
  const lines: string[] = [];
  if (manifest && resolved) {
    const status = manifest.statuses.find(
      (candidate) => candidate.id === resolved.status.value,
    );
    if (status) {
      const from = sourcePhrase(resolved.status.source, name);
      lines.push(
        `Status: ${escapeMarkdown(status.label)}${from ? `, ${from}` : ''}`,
      );
    }
    const label = manifest.labels.find(
      (candidate) => candidate.id === resolved.label.value,
    );
    if (label) {
      const from = sourcePhrase(resolved.label.source, name);
      lines.push(
        `Label: ${escapeMarkdown(label.label)}${from ? `, ${from}` : ''}`,
      );
    }
  }
  lines.push(wordsLine(project, scribble));
  const excluded = resolved && exclusionPhrase(resolved, name);
  if (excluded) {
    lines.push(excluded);
  }
  tooltip.appendMarkdown(`${lines.join('  \n')}\n\n`);
  if (manifest) {
    for (const { key, id } of unknownIds(scribble.meta, manifest)) {
      tooltip.appendMarkdown(
        `<span style="color:var(--vscode-editorWarning-foreground);">$(warning)</span> Unknown ${key} '${escapeMarkdown(id)}' in the front matter: it is not in ${MANIFEST_FILE}, so the ${key} is inherited.\n\n`,
      );
    }
  }
  const section = project.section(scribble.sectionId);
  tooltip.appendMarkdown(
    escapeMarkdown(
      `${section ? `${section.folder}/` : ''}${scribble.fileName}`,
    ),
  );
  return tooltip;
}

/** Escapes text for use inside markdown, without turning spaces into &nbsp;. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_[\]<>|~#]/g, '\\$&');
}

function countNodes(nodes: readonly ScribbleNode[]): number {
  return nodes.reduce(
    (sum, node) => sum + 1 + countNodes(node.children ?? []),
    0,
  );
}

/** "350 words, 35% of 1,000", and the total with children. */
function wordsLine(project: Project, scribble: ScribbleFile): string {
  const locale = vscode.env.language;
  const words =
    scribble.words === 0 ? 'No words yet' : formatWords(scribble.words, locale);
  const target = scribble.meta.target;
  const fraction = progress(scribble.words, target);
  const own =
    fraction === undefined || target === undefined
      ? words
      : `${words}, ${formatPercent(fraction, locale)} of ${formatWords(target, locale)}`;
  const location = project.locate(scribble.id);
  const total = project.wordTotals().nodes.get(scribble.id);
  return (location?.node.children?.length ?? 0) > 0 && total !== undefined
    ? `${own}  \n${formatWords(total, locale)} including children`
    : own;
}
