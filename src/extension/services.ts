import * as vscode from 'vscode';
import type { ExportsView } from './export/exportsView';
import type { ReviewView } from './review/reviewView';
import type { GitFeature } from './git/gitFeature';
import type { GitHubClient } from './git/github';
import type { LinkUpkeep } from './links/linkUpkeep';
import { guard } from './notify';
import type { OutlineElement } from './outline/outlineProvider';
import type { OutlineView } from './outline/outlineView';
import type { Project } from './project/project';
import type { ProjectManager } from './project/projectManager';
import type { UndoStore } from './project/undo';
import type { Prompter } from './prompts';

/** What command handlers need; built once in `activate`. */
export interface Services {
  readonly context: vscode.ExtensionContext;
  readonly manager: ProjectManager;
  readonly prompter: Prompter;
  readonly outline: OutlineView;
  /** The files exports made, in the Scribbler sidebar. */
  readonly exports: ExportsView;
  /** The open changes and comments, in the Scribbler sidebar. */
  readonly review: ReviewView;
  /** Undo for split, merge and import. */
  readonly undo: UndoStore;
  /** The Scribbler output channel. */
  readonly log: vscode.LogOutputChannel;
  /** Save points: git for every project. */
  readonly git: GitFeature;
  /** GitHub through VS Code's GitHub account (a fake in tests). */
  readonly github: GitHubClient;
  /** Keeps links working when scribbles are renamed or moved. */
  readonly links: LinkUpkeep;
  readonly testMode: boolean;
}

/** Registers a command whose errors are shown instead of lost. */
export function registerCommand(
  services: Services,
  id: string,
  handler: (...args: unknown[]) => unknown,
): void {
  services.context.subscriptions.push(
    vscode.commands.registerCommand(id, (...args: unknown[]) =>
      guard(services.testMode, () => handler(...args)),
    ),
  );
}

/**
 * The project a command without a target acts on: the element's project,
 * else the active editor's, else the only project, else the user's pick.
 */
export async function pickProject(
  services: Services,
  element?: OutlineElement,
): Promise<Project | undefined> {
  const { manager, outline } = services;
  const fromElement = element && outline.provider.project(element);
  if (fromElement) {
    return fromElement;
  }
  const editor = vscode.window.activeTextEditor;
  const fromEditor = editor && manager.projectFor(editor.document.uri);
  if (fromEditor) {
    return fromEditor;
  }
  const projects = manager.list();
  if (projects.length <= 1) {
    return projects[0];
  }
  const folder = await services.prompter.pickFolder(
    projects.map((project) => project.folder),
    'Pick a Scribbler project',
  );
  return folder && manager.get(folder.uri.toString());
}
