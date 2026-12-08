import * as vscode from 'vscode';
import { canHoldLink, isLinkableTitle } from '../../core/wikilinks';
import { escapeMarkdown } from '../outline/outlineProvider';
import type { ProjectManager } from '../project/projectManager';
import {
  describeScribble,
  documentLinks,
  LINK_SELECTOR,
  linkAt,
  linkProject,
  linkRange,
  placeOf,
  wikilinksEnabled,
} from './linkDocuments';

/**
 * Completion after `[[`, Ctrl/Cmd+click to open the target, and a hover
 * with the target's synopsis and metadata, in scribbles and Scrolls.
 * `scribbler.wikilinks.enabled: false` turns them off.
 */
export class WikilinkProviders
  implements
    vscode.CompletionItemProvider,
    vscode.DocumentLinkProvider,
    vscode.HoverProvider,
    vscode.Disposable
{
  private readonly disposables: vscode.Disposable[];

  constructor(private readonly manager: ProjectManager) {
    this.disposables = [
      vscode.languages.registerCompletionItemProvider(LINK_SELECTOR, this, '['),
      vscode.languages.registerDocumentLinkProvider(LINK_SELECTOR, this),
      vscode.languages.registerHoverProvider(LINK_SELECTOR, this),
    ];
  }

  dispose(): void {
    vscode.Disposable.from(...this.disposables).dispose();
  }

  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.CompletionItem[] | undefined {
    if (!wikilinksEnabled()) {
      return undefined;
    }
    const where = linkProject(this.manager, document);
    if (!where) {
      return undefined;
    }
    const line = document.lineAt(position.line).text;
    const typed = /(?<![!\\])\[\[([^[\]|]*)$/.exec(
      line.slice(0, position.character),
    );
    if (
      !typed ||
      !canHoldLink(document.getText(), position.line, {
        frontMatter: !where.scroll,
      })
    ) {
      return undefined;
    }
    const start = position.character - (typed[1] ?? '').length;
    // The editor may have closed the brackets already (`[[|]]`), or the
    // cursor is inside a title (`[[The St|orm]]`, `[[The St|orm|shown]]`):
    // the pick replaces the rest of it, up to the `]]` or the `|`.
    const rest = /^([^[\]|]*)(\]\]|\|)/.exec(line.slice(position.character));
    const closed = rest !== null;
    const range = new vscode.Range(
      position.line,
      start,
      position.line,
      position.character + (rest?.[1]?.length ?? 0),
    );
    const { project } = where;
    const trash = new Set(
      (project.manifest?.sections ?? [])
        .filter((section) => section.kind === 'trash')
        .map((section) => section.id),
    );
    const items: vscode.CompletionItem[] = [];
    for (const scribble of project.scribbles.values()) {
      if (trash.has(scribble.sectionId) || !isLinkableTitle(scribble.title)) {
        continue;
      }
      const item = new vscode.CompletionItem(
        scribble.title,
        vscode.CompletionItemKind.Reference,
      );
      item.detail = placeOf(project, scribble.id);
      item.insertText = closed ? scribble.title : `${scribble.title}]]`;
      item.filterText = scribble.title;
      item.range = range;
      items.push(item);
    }
    return items;
  }

  provideDocumentLinks(document: vscode.TextDocument): vscode.DocumentLink[] {
    if (!wikilinksEnabled()) {
      return [];
    }
    const where = linkProject(this.manager, document);
    if (!where) {
      return [];
    }
    const index = where.project.titleIndex();
    return documentLinks(document, where.scroll).flatMap((link) => {
      const id = index.target(link.target);
      const scribble =
        id === undefined ? undefined : where.project.scribbles.get(id);
      if (!scribble) {
        return [];
      }
      const documentLink = new vscode.DocumentLink(
        linkRange(link),
        scribble.uri,
      );
      documentLink.tooltip = `Open '${scribble.title}'`;
      return [documentLink];
    });
  }

  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.Hover | undefined {
    if (!wikilinksEnabled()) {
      return undefined;
    }
    const where = linkProject(this.manager, document);
    const link =
      where && linkAt(documentLinks(document, where.scroll), position);
    if (!where || !link) {
      return undefined;
    }
    const { project } = where;
    const resolved = project.titleIndex().resolve(link.target);
    let markdown: vscode.MarkdownString;
    switch (resolved.kind) {
      case 'unique':
      case 'trash':
        markdown = describeScribble(project, resolved.id);
        break;
      case 'ambiguous':
        markdown = new vscode.MarkdownString(
          escapeMarkdown(
            `${resolved.ids.length} scribbles are called '${link.target.trim()}': ${resolved.ids.map((id) => placeOf(project, id)).join(', ')}. Rename one of them to link to it.`,
          ),
        );
        break;
      case 'missing':
        markdown = new vscode.MarkdownString(
          escapeMarkdown(
            `No scribble in this project is called '${link.target.trim()}'.`,
          ),
        );
        break;
    }
    return new vscode.Hover(markdown, linkRange(link));
  }
}
