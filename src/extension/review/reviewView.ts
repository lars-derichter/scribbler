import * as vscode from 'vscode';
import {
  type CriticKind,
  type CriticMark,
  findMarks,
  type MarkSummary,
  markSummaries,
} from '../../core/critic';
import { walk } from '../../core/tree';
import { escapeMarkdown } from '../outline/outlineProvider';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';

export const REVIEW_VIEW = 'scribbler.review';

/** The command an item runs when clicked: opens the mark. */
export const OPEN_MARK_COMMAND = 'scribbler.openMark';

interface Base {
  key: string;
  projectKey: string;
}

export type ReviewElement =
  | (Base & { kind: 'project' })
  | (Base & { kind: 'scribble'; nodeId: string })
  | (Base & { kind: 'mark'; nodeId: string; index: number });

/** Whether a command's argument is an element of the Review view. */
export function isReviewElement(value: unknown): value is ReviewElement {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    'key' in value &&
    'projectKey' in value &&
    typeof (value as { key: unknown }).key === 'string' &&
    (value as { key: string }).key.startsWith('review|')
  );
}

/** How each kind is named and drawn. */
const KINDS: Record<
  CriticKind,
  { name: string; icon: string; color?: string; change: boolean }
> = {
  insertion: {
    name: 'Insertion',
    icon: 'diff-added',
    color: 'gitDecoration.addedResourceForeground',
    change: true,
  },
  deletion: {
    name: 'Deletion',
    icon: 'diff-removed',
    color: 'gitDecoration.deletedResourceForeground',
    change: true,
  },
  substitution: {
    name: 'Replacement',
    icon: 'diff-modified',
    color: 'gitDecoration.modifiedResourceForeground',
    change: true,
  },
  highlight: { name: 'Highlight', icon: 'symbol-color', change: false },
  comment: { name: 'Comment', icon: 'comment', change: false },
};

/**
 * The Review view: the open changes and comments of each project, grouped
 * per scribble in outline order, the Trash left out. It reads the marks
 * the model keeps (`ScribbleFile.marks`), which follow unsaved text, and
 * never reads files itself.
 */
export class ReviewProvider
  implements vscode.TreeDataProvider<ReviewElement>, vscode.Disposable
{
  private readonly emitter = new vscode.EventEmitter<
    ReviewElement | ReviewElement[] | undefined
  >();
  readonly onDidChangeTreeData = this.emitter.event;
  private readonly elements = new Map<string, ReviewElement>();
  private readonly subscriptions: vscode.Disposable[];

  /** What the view showed when it last refreshed. */
  private shown = '';
  /** How many times the view refreshed, for tests. */
  refreshes = 0;

  constructor(private readonly manager: ProjectManager) {
    this.shown = this.showing();
    // Marks that change while typing come with the word count.
    this.subscriptions = [
      manager.onDidChange(() => this.refresh()),
      manager.onDidChangeWords(() => this.refresh()),
    ];
  }

  /**
   * Redraws the view when what it shows changed: typing that leaves the
   * marks as they were does not redraw it.
   */
  private refresh(): void {
    const showing = this.showing();
    if (showing === this.shown) {
      return;
    }
    this.shown = showing;
    this.refreshes++;
    this.emitter.fire(undefined);
  }

  /** Everything the view shows, as one string to compare. */
  private showing(): string {
    return JSON.stringify(
      this.manager.list().map((project) => [
        project.key,
        project.title,
        this.scribbleIds(project).map((id) => {
          const scribble = project.scribbles.get(id);
          // A mark's column is not shown, and items find their mark in
          // the model when used.
          return [
            id,
            scribble?.title,
            scribble?.marks.map((mark) => [
              mark.kind,
              mark.start.line,
              mark.excerpt,
              mark.note,
              mark.author,
            ]),
          ];
        }),
      ]),
    );
  }

  dispose(): void {
    vscode.Disposable.from(...this.subscriptions).dispose();
    this.emitter.dispose();
  }

  /** One element object per key, so the view keeps its state. */
  private element<T extends ReviewElement>(element: T): T {
    const known = this.elements.get(element.key);
    if (known && JSON.stringify(known) === JSON.stringify(element)) {
      return known as T;
    }
    this.elements.set(element.key, element);
    return element;
  }

  /** An element the view has shown, by key. */
  byKey(key: string): ReviewElement | undefined {
    return this.elements.get(key);
  }

  getChildren(element?: ReviewElement): ReviewElement[] {
    if (!element) {
      const projects = this.manager
        .list()
        .filter((project) => this.scribbleIds(project).length > 0);
      if (projects.length === 1 && this.manager.list().length === 1) {
        return this.scribbles(projects[0] as Project);
      }
      return projects.map((project) =>
        this.element({
          kind: 'project',
          key: `review|${project.key}`,
          projectKey: project.key,
        }),
      );
    }
    const project = this.manager.get(element.projectKey);
    if (!project) {
      return [];
    }
    if (element.kind === 'project') {
      return this.scribbles(project);
    }
    if (element.kind === 'scribble') {
      const marks = project.scribbles.get(element.nodeId)?.marks ?? [];
      return marks.map((_, index) =>
        this.element({
          kind: 'mark',
          key: `review|${project.key}|${element.nodeId}|${index}`,
          projectKey: project.key,
          nodeId: element.nodeId,
          index,
        }),
      );
    }
    return [];
  }

  /** The scribble groups of a project. */
  private scribbles(project: Project): ReviewElement[] {
    return this.scribbleIds(project).map((nodeId) =>
      this.element({
        kind: 'scribble',
        key: `review|${project.key}|${nodeId}`,
        projectKey: project.key,
        nodeId,
      }),
    );
  }

  /** The group of a scribble, when it has marks. */
  groupOf(project: Project, nodeId: string): ReviewElement | undefined {
    // From the roots, as the view asks: `getParent` knows them then.
    return this.getChildren()
      .flatMap((root) =>
        root.kind === 'project' ? this.getChildren(root) : [root],
      )
      .find(
        (group) =>
          group.kind === 'scribble' &&
          group.projectKey === project.key &&
          group.nodeId === nodeId,
      );
  }

  /** The scribbles with marks, in outline order, the Trash left out. */
  private scribbleIds(project: Project): string[] {
    const sections = (project.manifest?.sections ?? []).filter(
      (section) => section.kind !== 'trash',
    );
    const ids: string[] = [];
    walk(sections, ({ node }) => {
      if ((project.scribbles.get(node.id)?.marks.length ?? 0) > 0) {
        ids.push(node.id);
      }
    });
    return ids;
  }

  getParent(element: ReviewElement): ReviewElement | undefined {
    if (element.kind === 'mark') {
      return this.elements.get(
        `review|${element.projectKey}|${element.nodeId}`,
      );
    }
    if (element.kind === 'scribble') {
      return this.elements.get(`review|${element.projectKey}`);
    }
    return undefined;
  }

  getTreeItem(element: ReviewElement): vscode.TreeItem {
    const project = this.manager.get(element.projectKey);
    if (element.kind === 'project') {
      const item = new vscode.TreeItem(
        project?.title ?? '',
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.iconPath = new vscode.ThemeIcon('book');
      item.contextValue = contextValue(
        'reviewProject',
        project
          ? this.scribbleIds(project).flatMap(
              (id) => project.scribbles.get(id)?.marks ?? [],
            )
          : [],
      );
      return item;
    }
    const scribble = project?.scribbles.get(element.nodeId);
    const marks = scribble?.marks ?? [];
    if (element.kind === 'scribble') {
      const item = new vscode.TreeItem(
        scribble?.title ?? element.nodeId,
        vscode.TreeItemCollapsibleState.Expanded,
      );
      const counts = countText(marks);
      item.description = counts;
      item.iconPath = new vscode.ThemeIcon('file');
      item.contextValue = contextValue('reviewScribble', marks);
      item.accessibilityInformation = {
        label: `${scribble?.title ?? ''}, ${counts}`,
      };
      item.tooltip = new vscode.MarkdownString(
        `**${escapeMarkdown(scribble?.title ?? '')}**\n\n${escapeMarkdown(counts)}`,
      );
      return item;
    }
    const mark = marks[element.index];
    if (!mark) {
      return new vscode.TreeItem('');
    }
    const kind = KINDS[mark.kind];
    const { label, description } = markText(mark);
    const item = new vscode.TreeItem(
      label,
      vscode.TreeItemCollapsibleState.None,
    );
    item.description = description;
    item.iconPath = new vscode.ThemeIcon(
      kind.icon,
      kind.color ? new vscode.ThemeColor(kind.color) : undefined,
    );
    item.contextValue = kind.change ? 'reviewChange' : 'reviewComment';
    item.command = {
      command: OPEN_MARK_COMMAND,
      title: 'Open',
      arguments: [element],
    };
    item.accessibilityInformation = {
      label: [label, description, `line ${mark.start.line + 1}`]
        .filter((part) => part !== '')
        .join(', '),
    };
    const tooltip = new vscode.MarkdownString();
    tooltip.appendMarkdown(
      `**${kind.name}** in ${escapeMarkdown(scribble?.title ?? '')}, line ${mark.start.line + 1}`,
    );
    if (mark.excerpt !== '') {
      tooltip.appendMarkdown(`\n\n${escapeMarkdown(mark.excerpt)}`);
    }
    if (mark.note !== undefined) {
      tooltip.appendMarkdown(
        `\n\n${mark.author ? `${escapeMarkdown(mark.author)}: ` : ''}${escapeMarkdown(mark.note)}`,
      );
    }
    item.tooltip = tooltip;
    return item;
  }
}

/** The Review view, for the commands that fill it. */
export class ReviewView implements vscode.Disposable {
  readonly provider: ReviewProvider;
  readonly treeView: vscode.TreeView<ReviewElement>;

  constructor(manager: ProjectManager) {
    this.provider = new ReviewProvider(manager);
    this.treeView = vscode.window.createTreeView(REVIEW_VIEW, {
      treeDataProvider: this.provider,
      showCollapseAll: true,
    });
  }

  dispose(): void {
    this.treeView.dispose();
    this.provider.dispose();
  }

  /** Opens the view at a scribble's marks; the focus stays where it is. */
  async show(project: Project, nodeId: string): Promise<void> {
    const group = this.provider.groupOf(project, nodeId);
    if (group) {
      await this.treeView.reveal(group, { select: true, expand: true });
    }
  }
}

/** An item's label and description: what it holds, and what kind it is. */
function markText(mark: MarkSummary): { label: string; description: string } {
  const kind = KINDS[mark.kind];
  const by = mark.author ? ` by ${mark.author}` : '';
  if (mark.note !== undefined) {
    return {
      label: mark.note === '' ? '(empty comment)' : mark.note,
      description:
        mark.kind === 'highlight'
          ? `Comment${by} on '${mark.excerpt}'`
          : `Comment${by}`,
    };
  }
  return {
    label: mark.excerpt === '' ? '(empty)' : mark.excerpt,
    description: kind.name,
  };
}

/**
 * A group's context value: its kind, then `changes` and `comments` for
 * what it holds, so its menu offers only the commands that apply.
 */
function contextValue(kind: string, marks: readonly MarkSummary[]): string {
  const changes = marks.some((mark) => KINDS[mark.kind].change);
  const comments = marks.some((mark) => !KINDS[mark.kind].change);
  return [kind, changes ? 'changes' : '', comments ? 'comments' : '']
    .filter((part) => part !== '')
    .join(' ');
}

/** `2 changes · 1 comment`. */
function countText(marks: readonly MarkSummary[]): string {
  const changes = marks.filter((mark) => KINDS[mark.kind].change).length;
  const comments = marks.length - changes;
  return [
    changes > 0 ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : '',
    comments > 0
      ? `${comments} ${comments === 1 ? 'comment' : 'comments'}`
      : '',
  ]
    .filter((part) => part !== '')
    .join(' · ');
}

/**
 * The mark a Review item stands for, found again in the text an editor
 * now has: the one that starts where the model says, else the one at its
 * index when it is of the same kind and holds the same text. Undefined
 * when it is gone.
 */
export function locateMark(
  document: vscode.TextDocument,
  summary: MarkSummary,
  index: number,
): CriticMark | undefined {
  const text = document.getText();
  const marks = findMarks(text).marks;
  const offset = document.offsetAt(
    new vscode.Position(summary.start.line, summary.start.character),
  );
  const atStart = marks.find(
    (mark) => mark.start === offset && mark.kind === summary.kind,
  );
  if (atStart) {
    return atStart;
  }
  const seen = markSummaries(text)[index];
  return seen &&
    seen.kind === summary.kind &&
    seen.excerpt === summary.excerpt &&
    seen.note === summary.note &&
    seen.author === summary.author
    ? marks[index]
    : undefined;
}
