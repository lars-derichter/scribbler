import * as vscode from 'vscode';
import {
  bodyWikilinks,
  findWikilinks,
  type Wikilink,
} from '../../core/wikilinks';
import { formatWords } from '../../core/words';
import { COMPOSITE_SCHEME, parseCompositeUri } from '../composite/compositeUri';
import { escapeMarkdown } from '../outline/outlineProvider';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';

/** The documents the wikilink features work in. */
export const LINK_SELECTOR: vscode.DocumentSelector = [
  { scheme: 'file', language: 'markdown' },
  { scheme: COMPOSITE_SCHEME },
];

/** Whether the editor features for wikilinks are on (the setting). */
export function wikilinksEnabled(): boolean {
  return vscode.workspace
    .getConfiguration('scribbler')
    .get<boolean>('wikilinks.enabled', true);
}

/**
 * The project a document's links resolve in: a scribble's own project, or
 * the project of a Scroll. Undefined for other documents.
 */
export function linkProject(
  manager: ProjectManager,
  document: vscode.TextDocument,
): { project: Project; scroll: boolean } | undefined {
  if (document.uri.scheme === COMPOSITE_SCHEME) {
    const key = parseCompositeUri(document.uri);
    const project = key && manager.get(key.projectKey);
    return project?.manifest ? { project, scroll: true } : undefined;
  }
  const project = manager.projectFor(document.uri);
  return project?.manifest && project.findByUri(document.uri)
    ? { project, scroll: false }
    : undefined;
}

/** The wikilinks of a scribble's document or a Scroll. */
export function documentLinks(
  document: vscode.TextDocument,
  scroll: boolean,
): Wikilink[] {
  const text = document.getText();
  return scroll ? bodyWikilinks(text) : findWikilinks(text);
}

/** The range of a whole link, `[[` to `]]`. */
export function linkRange(link: Wikilink): vscode.Range {
  return new vscode.Range(link.line, link.start, link.line, link.end);
}

/** The link the position is in (on its brackets included). */
export function linkAt(
  links: readonly Wikilink[],
  position: vscode.Position,
): Wikilink | undefined {
  return links.find(
    (link) =>
      link.line === position.line &&
      position.character >= link.start &&
      position.character <= link.end,
  );
}

/** Where a scribble sits: `Draft › Opening`, or the section alone. */
export function placeOf(project: Project, id: string): string {
  const location = project.locate(id);
  const section = location && project.section(location.sectionId);
  if (!location || !section) {
    return '';
  }
  const parent =
    location.parentId === null
      ? undefined
      : project.scribbles.get(location.parentId)?.title;
  return parent ? `${section.title} › ${parent}` : section.title;
}

/**
 * What a hover says about a scribble: its title and place, its synopsis,
 * and its status, label and words.
 */
export function describeScribble(
  project: Project,
  id: string,
): vscode.MarkdownString {
  const scribble = project.scribbles.get(id);
  const manifest = project.manifest;
  const markdown = new vscode.MarkdownString();
  if (!scribble || !manifest) {
    return markdown;
  }
  const location = project.locate(id);
  const trash =
    location !== undefined &&
    project.section(location.sectionId)?.kind === 'trash';
  markdown.appendMarkdown(
    `**${escapeMarkdown(scribble.title)}** (${trash ? 'in the Trash' : escapeMarkdown(placeOf(project, id))})`,
  );
  if (scribble.meta.synopsis) {
    markdown.appendMarkdown(`\n\n${escapeMarkdown(scribble.meta.synopsis)}`);
  }
  const resolved = project.resolve(id);
  const facts: string[] = [];
  const status = manifest.statuses.find(
    (candidate) => candidate.id === resolved?.status.value,
  );
  if (status) {
    facts.push(`Status: ${status.label}`);
  }
  const label = manifest.labels.find(
    (candidate) => candidate.id === resolved?.label.value,
  );
  if (label) {
    facts.push(`Label: ${label.label}`);
  }
  facts.push(
    scribble.exists
      ? scribble.words === 0
        ? 'No words yet'
        : formatWords(scribble.words, vscode.env.language)
      : 'The file is missing',
  );
  markdown.appendMarkdown(`\n\n${escapeMarkdown(facts.join(' · '))}`);
  return markdown;
}
