import * as vscode from 'vscode';
import { segmentAt } from '../../core/composite';
import {
  type BrokenMark,
  CLOSINGS,
  findMarks,
  OPENINGS,
} from '../../core/critic';
import type { Wikilink } from '../../core/wikilinks';
import { fileKey } from '../fsUtil';
import type { OutlineView } from '../outline/outlineView';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import {
  documentLinks,
  LINK_SELECTOR,
  linkProject,
  linkRange,
  placeOf,
  wikilinksEnabled,
} from './linkDocuments';

const SOURCE = 'Scribbler';
export const LINK_CODES = {
  unknown: 'unknown-link-target',
  ambiguous: 'ambiguous-link-target',
  trash: 'trashed-link-target',
} as const;

/** The codes of the warnings about CriticMarkup that is no mark. */
export const CRITIC_CODES = {
  unclosed: 'unclosed-critic-mark',
  nested: 'nested-critic-mark',
  separator: 'critic-substitution-without-separator',
} as const;

/** The command behind _Create Scribble 'X'_. */
export const CREATE_LINKED_COMMAND = 'scribbler.createLinkedScribble';

/** How long after the last keystroke the warnings follow. */
const DELAY_MS = 300;

/**
 * For the tests: per document (`fileKey`), the version whose warnings
 * were last worked out, whether it got any or not, and whether it was
 * shown in a tab then.
 */
export const linkChecks = new Map<
  string,
  { version: number; shown: boolean }
>();

/**
 * Warns about wikilinks whose target is unknown, ambiguous or in the
 * Trash, and about CriticMarkup that is no mark (not closed, holding
 * another mark, a substitution without `~>`), in scribbles outside the
 * Trash and Scrolls that are shown in an editor tab. A document opened
 * behind the scenes (by a link update, say) gets none, and the warnings
 * go when the last tab of a document closes. The warnings follow typing,
 * and every change to the project, since a title changed elsewhere can
 * mend or break a link. `scribbler.wikilinks.enabled: false` turns off
 * the link warnings only.
 */
export class LinkDiagnostics implements vscode.Disposable {
  private readonly collection =
    vscode.languages.createDiagnosticCollection('scribbler-links');
  private readonly disposables: vscode.Disposable[];
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly manager: ProjectManager) {
    this.disposables = [
      this.collection,
      vscode.workspace.onDidOpenTextDocument((document) =>
        this.update(document),
      ),
      vscode.workspace.onDidChangeTextDocument(({ document }) =>
        this.queue(document),
      ),
      vscode.workspace.onDidCloseTextDocument((document) => {
        clearTimeout(this.timers.get(document.uri.toString()));
        this.timers.delete(document.uri.toString());
        linkChecks.delete(fileKey(document.uri));
        this.collection.delete(document.uri);
      }),
      vscode.window.tabGroups.onDidChangeTabs(({ opened, closed }) =>
        this.tabsChanged([...opened, ...closed]),
      ),
      manager.onDidChange(() => this.updateAll()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('scribbler.wikilinks.enabled')) {
          this.updateAll();
        }
      }),
    ];
    this.updateAll();
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /** Brings the warnings of every open document up to date. */
  updateAll(): void {
    const shown = shownInTabs();
    for (const document of vscode.workspace.textDocuments) {
      this.update(document, shown);
    }
  }

  /** A document got its first tab, or lost its last one. */
  private tabsChanged(tabs: readonly vscode.Tab[]): void {
    const keys = new Set(tabs.flatMap((tab) => tabUris(tab)).map(fileKey));
    if (keys.size === 0) {
      return;
    }
    const shown = shownInTabs();
    for (const document of vscode.workspace.textDocuments) {
      if (keys.has(fileKey(document.uri))) {
        this.update(document, shown);
      }
    }
  }

  private queue(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        if (!document.isClosed) {
          this.update(document);
        }
      }, DELAY_MS),
    );
  }

  /** The warnings of one document, now. */
  update(document: vscode.TextDocument, shown = shownInTabs()): void {
    const key = fileKey(document.uri);
    linkChecks.set(key, { version: document.version, shown: shown.has(key) });
    const where = shown.has(key)
      ? linkProject(this.manager, document)
      : undefined;
    if (!where || (!where.scroll && inTrash(where.project, document.uri))) {
      this.collection.delete(document.uri);
      return;
    }
    const diagnostics = [
      ...(wikilinksEnabled() ? this.linkWarnings(document, where) : []),
      ...criticWarnings(document, where.scroll),
    ];
    this.collection.set(document.uri, diagnostics);
  }

  /** The warnings about the links of a document. */
  private linkWarnings(
    document: vscode.TextDocument,
    { project, scroll }: { project: Project; scroll: boolean },
  ): vscode.Diagnostic[] {
    const index = project.titleIndex();
    return documentLinks(document, scroll).flatMap((link) => {
      const resolved = index.resolve(link.target);
      const title = cleanTarget(link);
      let message: string;
      let code: string;
      switch (resolved.kind) {
        case 'unique':
          return [];
        case 'missing':
          message = `No scribble is called '${title}'.`;
          code = LINK_CODES.unknown;
          break;
        case 'ambiguous':
          message = `${resolved.ids.length} scribbles are called '${title}' (${resolved.ids.map((id) => placeOf(project, id)).join(', ')}), so the link cannot tell which one it means. Rename one of them.`;
          code = LINK_CODES.ambiguous;
          break;
        case 'trash':
          message = `'${title}' is in the Trash. Restore it, or link to another scribble.`;
          code = LINK_CODES.trash;
          break;
      }
      const diagnostic = new vscode.Diagnostic(
        linkRange(link),
        message,
        vscode.DiagnosticSeverity.Warning,
      );
      diagnostic.source = SOURCE;
      diagnostic.code = code;
      return [diagnostic];
    });
  }
}

/** The warnings about CriticMarkup that is no mark, on its opening. */
function criticWarnings(
  document: vscode.TextDocument,
  scroll: boolean,
): vscode.Diagnostic[] {
  return findMarks(document.getText(), { frontMatter: !scroll }).broken.map(
    (mark) => {
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(
          document.positionAt(mark.start),
          document.positionAt(mark.end),
        ),
        brokenMessage(mark),
        vscode.DiagnosticSeverity.Warning,
      );
      diagnostic.source = SOURCE;
      diagnostic.code = CRITIC_CODES[mark.reason];
      return diagnostic;
    },
  );
}

/** Why an opening is no mark, and what to do about it. */
export function brokenMessage(
  mark: Pick<BrokenMark, 'kind' | 'reason'>,
): string {
  const opening = OPENINGS[mark.kind];
  const closing = CLOSINGS[mark.kind];
  const name = mark.kind;
  switch (mark.reason) {
    case 'unclosed':
      return `This ${opening} has no ${closing} in its paragraph, so it is not a CriticMarkup ${name}. A mark ends in the paragraph, heading, list item or table cell it starts in. Close it, or write \\${opening} to keep it as text.`;
    case 'nested':
      return `Another mark starts before this ${opening} is closed, so it is not a CriticMarkup ${name}: marks cannot hold one another. Close it before the next mark starts.`;
    case 'separator':
      return `This ${opening} has no ~> between the old and the new text, so it is not a CriticMarkup substitution. Write {~~old~>new~~}.`;
  }
}

/** The documents shown in an editor tab, by `fileKey`. */
function shownInTabs(): Set<string> {
  return new Set(
    vscode.window.tabGroups.all
      .flatMap((group) => group.tabs)
      .flatMap((tab) => tabUris(tab))
      .map(fileKey),
  );
}

/** The text a tab shows: the file, or the changed side of a diff. */
function tabUris(tab: vscode.Tab): vscode.Uri[] {
  const { input } = tab;
  if (input instanceof vscode.TabInputText) {
    return [input.uri];
  }
  if (input instanceof vscode.TabInputTextDiff) {
    return [input.modified];
  }
  return [];
}

function inTrash(project: Project, uri: vscode.Uri): boolean {
  const scribble = project.findByUri(uri);
  return (
    scribble !== undefined &&
    project.section(scribble.sectionId)?.kind === 'trash'
  );
}

/** A link's target as a title: spaces collapsed, ends trimmed. */
function cleanTarget(link: Wikilink): string {
  return link.target.replace(/\s+/g, ' ').trim();
}

/**
 * Quick fixes: _Create Scribble 'X'_ for an unknown target (next to the
 * scribble holding the link), and _Rename 'X' in <section>…_ for each
 * scribble an ambiguous link could mean.
 */
export class LinkCodeActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];
  static readonly selector = LINK_SELECTOR;

  constructor(
    private readonly manager: ProjectManager,
    private readonly outline: OutlineView,
  ) {}

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const where = linkProject(this.manager, document);
    if (!where) {
      return [];
    }
    const { project } = where;
    const links = documentLinks(document, where.scroll);
    return context.diagnostics.flatMap((diagnostic) => {
      if (diagnostic.source !== SOURCE) {
        return [];
      }
      const link = links.find((candidate) =>
        linkRange(candidate).isEqual(diagnostic.range),
      );
      if (!link) {
        return [];
      }
      const title = cleanTarget(link);
      if (diagnostic.code === LINK_CODES.unknown) {
        const holder = where.scroll
          ? segmentAt(document.getText(), link.line)?.id
          : project.findByUri(document.uri)?.id;
        const create = new vscode.CodeAction(
          `Create Scribble '${title}'`,
          vscode.CodeActionKind.QuickFix,
        );
        create.diagnostics = [diagnostic];
        create.isPreferred = true;
        create.command = {
          command: CREATE_LINKED_COMMAND,
          title: create.title,
          arguments: [project.key, holder, title],
        };
        return [create];
      }
      if (diagnostic.code === LINK_CODES.ambiguous) {
        const resolved = project.titleIndex().resolve(link.target);
        if (resolved.kind !== 'ambiguous') {
          return [];
        }
        const sectionOf = (id: string) =>
          project.section(project.locate(id)?.sectionId ?? '')?.title ?? '';
        return resolved.ids.map((id) => {
          const scribble = project.scribbles.get(id);
          // Two candidates in one section: the file name tells them apart.
          const shared =
            resolved.ids.filter((other) => sectionOf(other) === sectionOf(id))
              .length > 1;
          const where = shared
            ? `${sectionOf(id)} (${scribble?.fileName ?? id})`
            : sectionOf(id);
          const rename = new vscode.CodeAction(
            `Rename '${scribble?.title ?? title}' in ${where}…`,
            vscode.CodeActionKind.QuickFix,
          );
          rename.diagnostics = [diagnostic];
          rename.command = {
            command: 'scribbler.renameScribble',
            title: rename.title,
            arguments: [this.outline.provider.scribbleElement(project, id)],
          };
          return rename;
        });
      }
      return [];
    });
  }
}
