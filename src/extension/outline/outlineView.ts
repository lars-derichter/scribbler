import * as vscode from 'vscode';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import { OutlineDragAndDrop } from './dragAndDrop';
import {
  type OutlineElement,
  OutlineProvider,
  type ScribbleElement,
} from './outlineProvider';

export const OUTLINE_VIEW = 'scribbles.outline';

/** The Outline tree view and helpers to read its selection. */
export class OutlineView implements vscode.Disposable {
  readonly provider: OutlineProvider;
  readonly treeView: vscode.TreeView<OutlineElement>;

  readonly dragAndDrop: OutlineDragAndDrop;

  constructor(manager: ProjectManager, testMode: boolean) {
    this.provider = new OutlineProvider(manager);
    this.dragAndDrop = new OutlineDragAndDrop(manager, testMode);
    this.treeView = vscode.window.createTreeView(OUTLINE_VIEW, {
      treeDataProvider: this.provider,
      dragAndDropController: this.dragAndDrop,
      canSelectMany: true,
      showCollapseAll: true,
    });
  }

  dispose(): void {
    this.treeView.dispose();
    this.provider.dispose();
  }

  /**
   * The elements a command acts on. Context menus pass the clicked element
   * and the selection; keybindings and the palette pass nothing, so the
   * view's selection counts.
   */
  targets(arg?: unknown, args?: unknown): OutlineElement[] {
    if (isElement(arg)) {
      if (Array.isArray(args) && args.some((item) => item === arg)) {
        return args.filter(isElement);
      }
      return [arg];
    }
    return [...this.treeView.selection];
  }

  /**
   * Selects the scribble without moving the focus, when the view is visible.
   * Right after a change the view may not know the new item yet, so this
   * retries for a moment.
   */
  async select(project: Project, nodeId: string): Promise<void> {
    if (!this.treeView.visible) {
      return;
    }
    const element = this.provider.scribbleElement(project, nodeId);
    for (let attempt = 0; ; attempt++) {
      try {
        await this.treeView.reveal(element, {
          select: true,
          focus: false,
          expand: false,
        });
        return;
      } catch (error) {
        if (attempt >= 20) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }

  scribbleTargets(arg?: unknown, args?: unknown): ScribbleElement[] {
    return this.targets(arg, args).filter(
      (element): element is ScribbleElement => element.kind === 'scribble',
    );
  }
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
