import type { ScribbleNode } from '../core/manifest';
import { shownMessages } from './notify';
import type { Project } from './project/project';
import type { ProjectManager } from './project/projectManager';
import type { QueuedPrompter } from './prompts';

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

/** What `activate` returns in test mode, for e2e assertions. */
export interface TestApi {
  readonly prompter: QueuedPrompter;
  readonly messages: { level: string; text: string }[];
  /** Waits until pending loads and reloads have finished. */
  idle(): Promise<void>;
  projects(): PlainProject[];
}

export function createTestApi(
  manager: ProjectManager,
  prompter: QueuedPrompter,
): TestApi {
  return {
    prompter,
    messages: shownMessages,
    idle: () => manager.idle(),
    projects: () => manager.list().map(plainProject),
  };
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
