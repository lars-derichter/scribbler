import * as vscode from 'vscode';
import {
  type SelectedItem,
  type SelectionFlags,
  selectionFlags,
} from '../../core/selection';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import { OutlineDragAndDrop } from './dragAndDrop';
import {
  type OutlineElement,
  OutlineProvider,
  type ScribbleElement,
} from './outlineProvider';

export const OUTLINE_VIEW = 'scribbler.outline';

/** The Outline tree view and helpers to read its selection. */
/**
 * The argument the outline's keybindings pass: act on the outline's visible
 * selection only.
 */
export const OUTLINE_KEY = 'outlineKey';

export class OutlineView implements vscode.Disposable {
  readonly provider: OutlineProvider;
  readonly treeView: vscode.TreeView<OutlineElement>;

  readonly dragAndDrop: OutlineDragAndDrop;

  private readonly disposables: vscode.Disposable[] = [];
  private published = '';
  private selected: readonly OutlineElement[] = [];
  private readonly selectionChanged = new vscode.EventEmitter<void>();
  /** Fires after the selection changed (`selection` is the new one). */
  readonly onDidChangeSelection = this.selectionChanged.event;

  constructor(
    private readonly manager: ProjectManager,
    testMode: boolean,
  ) {
    this.provider = new OutlineProvider(manager);
    this.dragAndDrop = new OutlineDragAndDrop(manager, testMode);
    this.treeView = vscode.window.createTreeView(OUTLINE_VIEW, {
      treeDataProvider: this.provider,
      dragAndDropController: this.dragAndDrop,
      canSelectMany: true,
      showCollapseAll: true,
    });
    this.disposables.push(
      this.treeView.onDidChangeSelection(({ selection }) => {
        this.selected = selection;
        this.publishSelection();
        this.selectionChanged.fire();
      }),
      this.selectionChanged,
      this.treeView.onDidChangeVisibility(() => this.publishSelection()),
      manager.onDidChange(() => {
        // Deleted elements stay selected in VS Code's eyes until the next
        // selection event; they are no target.
        this.selected = this.selected.filter((element) =>
          this.provider.exists(element),
        );
        this.publishSelection();
      }),
    );
    this.publishSelection();
  }

  dispose(): void {
    vscode.Disposable.from(...this.disposables).dispose();
    this.treeView.dispose();
    this.provider.dispose();
  }

  /**
   * The selected elements, as of the last selection event. Right after the
   * tree refreshes, `treeView.selection` reads as empty until VS Code has
   * fetched the items again, although nothing was deselected.
   */
  get selection(): readonly OutlineElement[] {
    return this.selected;
  }

  /**
   * Test hook (e2e only): makes `elements` the selection, as a
   * multi-selection in the view would. VS Code's tree view API selects one
   * element at a time, and extending a selection with the keyboard needs
   * the window's focus.
   */
  setSelectionForTest(elements: readonly OutlineElement[]): void {
    this.selected = elements;
    this.publishSelection();
    this.selectionChanged.fire();
  }

  /**
   * The selection while the view is visible, else nothing: a selection
   * nobody can see is no target for the Inspector or for commands run from
   * the palette.
   */
  get visibleSelection(): readonly OutlineElement[] {
    return this.treeView.visible ? this.selected : [];
  }

  /**
   * What the visible selection is, as `scribbler.selection.*` context keys:
   * a palette command offered for a selection nobody can see would act on
   * something else than the writer expects.
   */
  selectionFlags(): SelectionFlags {
    return selectionFlags(
      this.visibleSelection.map((element): SelectedItem => {
        const project = this.provider.project(element);
        if (element.kind === 'scribble') {
          const scribble = project?.scribbles.get(element.nodeId);
          const section = project?.section(scribble?.sectionId ?? '');
          return {
            kind: 'scribble',
            trash: section?.kind === 'trash',
            missing: scribble?.exists === false,
          };
        }
        if (element.kind === 'section') {
          return {
            kind: 'section',
            trash: project?.section(element.sectionId)?.kind === 'trash',
          };
        }
        return { kind: element.kind };
      }),
    );
  }

  private publishSelection(): void {
    const flags = this.selectionFlags();
    const signature = JSON.stringify(flags);
    if (signature === this.published) {
      return;
    }
    this.published = signature;
    for (const [name, value] of Object.entries(flags)) {
      void vscode.commands.executeCommand(
        'setContext',
        `scribbler.selection.${name}`,
        value,
      );
    }
  }

  /**
   * The elements a command acts on. Context menus pass the clicked element
   * and the selection. The outline's own keys pass `OUTLINE_KEY` and act on
   * the visible selection only: with nothing selected they act on nothing,
   * never on the editor the writer happens to have open. The palette passes
   * nothing, so the visible selection counts, else the active editor's
   * scribble. A selection in a hidden outline is never a target: it may be
   * a scribble the writer left long ago.
   */
  targets(arg?: unknown, args?: unknown): OutlineElement[] {
    if (isElement(arg)) {
      if (Array.isArray(args) && args.some((item) => item === arg)) {
        return args.filter(isElement);
      }
      return [arg];
    }
    const visible = this.visibleSelection;
    if (visible.length > 0 || arg === OUTLINE_KEY) {
      return [...visible];
    }
    const active = this.activeScribble();
    return active ? [active] : [];
  }

  /** The scribble in the active text editor, as an outline element. */
  activeScribble(): ScribbleElement | undefined {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const project = uri && this.manager.projectFor(uri);
    const scribble = uri && project?.findByUri(uri);
    return project && scribble
      ? this.provider.scribbleElement(project, scribble.id)
      : undefined;
  }

  /**
   * Selects the scribble. Right after a change the view may not know the
   * new item yet, and right after a refresh or while the view opens VS Code
   * can drop a new selection, so this retries for a few seconds until the
   * selection holds. By default it only acts while the view is visible and
   * leaves the focus where it is; `reveal` opens the view and focuses it,
   * for Reveal in Scribbler View. A retry stops when `isCurrent` says a newer
   * request took over, and, without `reveal`, when the view was hidden (a
   * reveal would open it again) or the selection changed to something else
   * in the meantime (the user picked another item). Returns
   * false when it gave up without the selection holding.
   */
  async select(
    project: Project,
    nodeId: string,
    options: { reveal?: boolean; isCurrent?: () => boolean } = {},
  ): Promise<boolean> {
    return this.selectElement(
      this.provider.scribbleElement(project, nodeId),
      options,
    );
  }

  /** `select` for any outline element. */
  async selectElement(
    element: OutlineElement,
    options: { reveal?: boolean; isCurrent?: () => boolean } = {},
  ): Promise<boolean> {
    for (let attempt = 0; ; attempt++) {
      if (options.isCurrent && !options.isCurrent()) {
        return true;
      }
      if (!options.reveal && !this.treeView.visible) {
        return true;
      }
      const before = this.selected;
      try {
        await this.treeView.reveal(element, {
          select: true,
          focus: options.reveal ?? false,
          expand: options.reveal ?? false,
        });
      } catch (error) {
        if (attempt >= 20) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (this.selected.includes(element)) {
        return true;
      }
      if (this.treeView.selection.includes(element)) {
        // Selected, but no event told us: an element dropped from
        // `selected` while it was briefly missing from the outline stays
        // selected in VS Code, which then sees no change to report.
        this.selected = this.treeView.selection;
        this.publishSelection();
        return true;
      }
      if (options.isCurrent && !options.isCurrent()) {
        return true;
      }
      const userPicked =
        !options.reveal &&
        this.selected.length > 0 &&
        !sameElements(this.selected, before);
      if (userPicked) {
        return true;
      }
      // Dropped: reveal once more.
      if (attempt >= 20) {
        return false;
      }
    }
  }

  scribbleTargets(arg?: unknown, args?: unknown): ScribbleElement[] {
    return this.targets(arg, args).filter(
      (element): element is ScribbleElement => element.kind === 'scribble',
    );
  }
}

function sameElements(
  a: readonly OutlineElement[],
  b: readonly OutlineElement[],
): boolean {
  return a.length === b.length && a.every((element) => b.includes(element));
}

function isElement(value: unknown): value is OutlineElement {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    'key' in value &&
    'projectKey' in value
  );
}
