import * as vscode from 'vscode';
import {
  type SelectedItem,
  type SelectionFlags,
  selectionFlags,
} from '../../core/selection';
import { isComposite, parseCompositeUri } from '../composite/compositeUri';
import type { LinkUpkeep } from '../links/linkUpkeep';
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
/**
 * The argument of the outline's toolbar buttons (`scribbler.outline.*`): its
 * view/title commands get none of their own.
 */
export const OUTLINE_TOOLBAR = 'outlineToolbar';
/**
 * The argument the keybindings of a scribble's editor pass: act on the
 * scribble open in it only.
 */
export const EDITOR_KEY = 'editorKey';

/** The scribble under the cursor of a Scroll. */
export type ScrollSegment = (
  editor: vscode.TextEditor,
) => { project: Project; id: string } | undefined;

export class OutlineView implements vscode.Disposable {
  readonly provider: OutlineProvider;
  readonly treeView: vscode.TreeView<OutlineElement>;

  readonly dragAndDrop: OutlineDragAndDrop;

  private readonly disposables: vscode.Disposable[] = [];
  private published = '';
  private selected: readonly OutlineElement[] = [];
  /**
   * Where the writer worked last: the outline (a selection change, an
   * outline key, a context menu) or a text editor on a project file (a
   * new active editor, a cursor moved by hand). Palette commands act there.
   */
  private surface: 'outline' | 'editor' = 'outline';
  /** Set once the Scroll is registered. */
  private scrollSegment: ScrollSegment | undefined;
  private readonly selectionChanged = new vscode.EventEmitter<void>();
  /** Fires after the selection changed (`selection` is the new one). */
  readonly onDidChangeSelection = this.selectionChanged.event;

  constructor(
    private readonly manager: ProjectManager,
    links: LinkUpkeep,
    testMode: boolean,
  ) {
    this.provider = new OutlineProvider(manager);
    this.dragAndDrop = new OutlineDragAndDrop(manager, links, testMode);
    this.treeView = vscode.window.createTreeView(OUTLINE_VIEW, {
      treeDataProvider: this.provider,
      dragAndDropController: this.dragAndDrop,
      canSelectMany: true,
      showCollapseAll: true,
    });
    this.disposables.push(
      this.treeView.onDidChangeSelection(({ selection }) => {
        this.selected = selection;
        this.surface = 'outline';
        this.publishSelection();
        this.selectionChanged.fire();
      }),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        // A click in the outline opens the scribble it selects: that
        // editor is no move away from the outline.
        const active = this.activeScribble();
        if (
          editor &&
          this.inProject(editor) &&
          !(active && this.visibleSelection.includes(active))
        ) {
          this.surface = 'editor';
        }
        this.publishSelection();
      }),
      vscode.window.onDidChangeTextEditorSelection(({ textEditor, kind }) => {
        // Only the writer's own cursor moves: not an edit, a command or
        // the extension moving it.
        const byHand =
          kind === vscode.TextEditorSelectionChangeKind.Keyboard ||
          kind === vscode.TextEditorSelectionChangeKind.Mouse;
        if (byHand && this.surface !== 'editor' && this.inProject(textEditor)) {
          this.surface = 'editor';
          this.publishSelection();
        }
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
    this.surface = 'outline';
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
   * What palette commands act on, as `scribbler.selection.*` context keys:
   * the visible selection, or nothing when they act on the active editor's
   * scribble (see `targets()`), so `!scribbler.selection.any &&
   * scribbler.activeEditorIsScribble` holds exactly then. A palette command
   * offered for a selection nobody can see would act on something else than
   * the writer expects.
   */
  selectionFlags(): SelectionFlags {
    return flagsOf(this, this.paletteUsesEditor() ? [] : this.visibleSelection);
  }

  /**
   * What the visible selection is, as `scribbler.outlineSelection.*`
   * context keys, for the outline's own keys and context menu, which act on
   * it whatever the writer did last.
   */
  outlineSelectionFlags(): SelectionFlags {
    return flagsOf(this, this.visibleSelection);
  }

  /**
   * True when palette commands act on the active editor's scribble: the
   * writer used a text editor after the outline, and it shows a scribble
   * or a Scroll. In a Scroll the cursor may be in no scribble (above the
   * first marker): then they act on nothing, never on the outline.
   */
  private paletteUsesEditor(): boolean {
    return (
      this.surface === 'editor' &&
      // The Scroll first: finding the scribble under its cursor reads it.
      (this.activeIsScroll() || this.activeScribble() !== undefined)
    );
  }

  /** Whether the editor shows a file of a project, or one of its Scrolls. */
  private inProject(editor: vscode.TextEditor): boolean {
    const { uri } = editor.document;
    return isComposite(uri)
      ? this.scrollProject(uri) !== undefined
      : this.manager.projectFor(uri) !== undefined;
  }

  /** The project of a Scroll's URI, if it is open. */
  private scrollProject(uri: vscode.Uri): Project | undefined {
    const key = parseCompositeUri(uri);
    return key && this.manager.get(key.projectKey);
  }

  /** Whether the active editor is a Scroll of an open project. */
  private activeIsScroll(): boolean {
    const editor = vscode.window.activeTextEditor;
    return editor !== undefined && isComposite(editor.document.uri)
      ? this.inProject(editor)
      : false;
  }

  /** Tells the outline how to find the scribble under a Scroll's cursor. */
  setScrollSegment(segment: ScrollSegment): void {
    this.scrollSegment = segment;
  }

  private publishSelection(): void {
    const families = {
      selection: this.selectionFlags(),
      outlineSelection: this.outlineSelectionFlags(),
    };
    const signature = JSON.stringify(families);
    if (signature === this.published) {
      return;
    }
    this.published = signature;
    for (const [family, flags] of Object.entries(families)) {
      for (const [name, value] of Object.entries(flags)) {
        void vscode.commands.executeCommand(
          'setContext',
          `scribbler.${family}.${name}`,
          value,
        );
      }
    }
  }

  /**
   * The elements a command acts on. Context menus pass the clicked element
   * and the selection. The outline's own keys pass `OUTLINE_KEY` and act on
   * the visible selection only: with nothing selected they act on nothing,
   * never on the editor the writer happens to have open. The toolbar passes
   * `OUTLINE_TOOLBAR`: the visible selection, else the active editor's
   * scribble. All three count as using the outline. The editor's own keys
   * pass `EDITOR_KEY` and act on the active editor's scribble only, never
   * on the selection. The palette passes
   * nothing: it acts where the writer worked last, the visible selection
   * or the active editor's scribble (in a Scroll, the one under the
   * cursor), else on whichever of the two there is. A selection in a
   * hidden outline is never a target: it may be a scribble the writer left
   * long ago.
   */
  targets(arg?: unknown, args?: unknown): OutlineElement[] {
    if (isElement(arg) || arg === OUTLINE_KEY || arg === OUTLINE_TOOLBAR) {
      this.useOutline();
    }
    if (isElement(arg)) {
      if (Array.isArray(args) && args.some((item) => item === arg)) {
        return args.filter(isElement);
      }
      return [arg];
    }
    const visible = this.visibleSelection;
    if (arg === OUTLINE_KEY) {
      return [...visible];
    }
    const active = this.activeScribble();
    if (arg === EDITOR_KEY) {
      return active ? [active] : [];
    }
    if (arg === OUTLINE_TOOLBAR) {
      return visible.length > 0 ? [...visible] : active ? [active] : [];
    }
    if (this.paletteUsesEditor()) {
      return active ? [active] : [];
    }
    if (visible.length > 0) {
      return [...visible];
    }
    return active ? [active] : [];
  }

  private useOutline(): void {
    if (this.surface !== 'outline') {
      this.surface = 'outline';
      this.publishSelection();
    }
  }

  /**
   * The scribble in the active text editor, as an outline element: in a
   * Scroll, the one under the cursor.
   */
  activeScribble(): ScribbleElement | undefined {
    const editor = vscode.window.activeTextEditor;
    const uri = editor?.document.uri;
    if (editor && uri && isComposite(uri)) {
      const segment = this.scrollSegment?.(editor);
      return segment
        ? this.provider.scribbleElement(segment.project, segment.id)
        : undefined;
    }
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
   * for Reveal in Outline. A retry stops when `isCurrent` says a newer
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

export function isElement(value: unknown): value is OutlineElement {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    'key' in value &&
    'projectKey' in value
  );
}

/** The `SelectionFlags` of `elements` of `view`'s outline. */
function flagsOf(
  view: OutlineView,
  elements: readonly OutlineElement[],
): SelectionFlags {
  return selectionFlags(
    elements.map((element): SelectedItem => {
      const project = view.provider.project(element);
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
