import * as vscode from 'vscode';
import { markerId, segmentRanges } from '../../core/composite';
import { escapeMarkdown } from '../outline/outlineProvider';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import {
  COMPOSITE_SCHEME,
  isComposite,
  parseCompositeUri,
} from './compositeUri';

/** The command a marker's hover runs: opens a scribble by id. */
export const OPEN_AT_COMMAND = 'scribbles.openScribbleAt';

/** A marker's decoration as drawn, for tests. */
export interface MarkerLook {
  line: number;
  id: string;
  text: string;
  /** ThemeColor id of the text. */
  color: string;
}

/** How long after typing the markers are drawn again. */
const DELAY_MS = 100;

/**
 * Draws the markers of Scrivenings views: the marker line dimmed, the
 * scribble's title (and status, label, exclusion) after it. Also the
 * hover on a marker and folding per scribble.
 */
export class CompositeDecorations implements vscode.Disposable {
  private readonly type = vscode.window.createTextEditorDecorationType({
    opacity: '0.5',
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
  });
  private readonly disposables: vscode.Disposable[] = [];
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The looks last drawn per document, for tests. */
  private readonly drawn = new Map<string, MarkerLook[]>();

  constructor(private readonly manager: ProjectManager) {
    const selector = { scheme: COMPOSITE_SCHEME };
    this.disposables.push(
      this.type,
      vscode.window.onDidChangeVisibleTextEditors(() => this.drawAll()),
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        if (isComposite(document.uri)) {
          this.queue(document);
        }
      }),
      manager.onDidChange(() => this.drawAll()),
      vscode.workspace.onDidCloseTextDocument((document) => {
        clearTimeout(this.timers.get(document.uri.toString()));
        this.timers.delete(document.uri.toString());
        this.drawn.delete(document.uri.toString());
      }),
      vscode.languages.registerHoverProvider(selector, {
        provideHover: (document, position) => this.hover(document, position),
      }),
      vscode.languages.registerFoldingRangeProvider(selector, {
        provideFoldingRanges: (document) => this.foldingRanges(document),
      }),
    );
    this.drawAll();
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /** The markers last drawn in a document. */
  looks(uri: vscode.Uri): MarkerLook[] {
    return this.drawn.get(uri.toString()) ?? [];
  }

  private queue(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        for (const editor of vscode.window.visibleTextEditors) {
          if (editor.document === document) {
            this.draw(editor);
          }
        }
      }, DELAY_MS),
    );
  }

  private drawAll(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      if (isComposite(editor.document.uri)) {
        this.draw(editor);
      }
    }
  }

  private projectOf(document: vscode.TextDocument): Project | undefined {
    const key = parseCompositeUri(document.uri);
    return key && this.manager.get(key.projectKey);
  }

  private draw(editor: vscode.TextEditor): void {
    const { document } = editor;
    const project = this.projectOf(document);
    const looks: MarkerLook[] = [];
    const options: vscode.DecorationOptions[] = [];
    for (let line = 0; line < document.lineCount; line++) {
      const text = document.lineAt(line).text;
      const id = markerId(text);
      const scribble =
        id === undefined ? undefined : project?.scribbles.get(id);
      if (!project || id === undefined || !scribble) {
        continue;
      }
      const look = markerLook(project, id);
      looks.push({ line, id, ...look });
      options.push({
        range: new vscode.Range(line, 0, line, text.length),
        renderOptions: {
          after: {
            contentText: `  ${look.text}`,
            color: new vscode.ThemeColor(look.color),
            fontStyle: 'italic',
          },
        },
      });
    }
    editor.setDecorations(this.type, options);
    this.drawn.set(document.uri.toString(), looks);
  }

  private hover(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.Hover | undefined {
    const line = document.lineAt(position.line);
    const id = markerId(line.text);
    const project = this.projectOf(document);
    const scribble = id === undefined ? undefined : project?.scribbles.get(id);
    if (!project || !scribble || id === undefined) {
      return undefined;
    }
    const section = project.section(scribble.sectionId);
    const path = `${section ? `${section.folder}/` : ''}${scribble.fileName}`;
    const args = encodeURIComponent(JSON.stringify([project.key, id]));
    const markdown = new vscode.MarkdownString(
      `**${escapeMarkdown(scribble.title)}**\n\n${escapeMarkdown(path)}${project.resolve(id)?.exported === false ? ' · excluded from export' : ''}\n\n[Open scribble](command:${OPEN_AT_COMMAND}?${args})\n\nThis line marks where the scribble starts in Scrivenings. Leave it as it is.`,
    );
    markdown.isTrusted = { enabledCommands: [OPEN_AT_COMMAND] };
    return new vscode.Hover(markdown, line.range);
  }

  /** One folding range per scribble, from its marker. */
  foldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
    return segmentRanges(document.getText())
      .filter((range) => range.end > range.start)
      .map(
        (range) =>
          new vscode.FoldingRange(
            range.start,
            range.end,
            vscode.FoldingRangeKind.Region,
          ),
      );
  }
}

/**
 * What a marker says after it: the title, status and label, and whether
 * the scribble is excluded from export; tinted with the label colour.
 */
export function markerLook(
  project: Project,
  id: string,
): { text: string; color: string } {
  const scribble = project.scribbles.get(id);
  const manifest = project.manifest;
  const resolved = project.resolve(id);
  const status = manifest?.statuses.find(
    (candidate) => candidate.id === resolved?.status.value,
  );
  const label = manifest?.labels.find(
    (candidate) => candidate.id === resolved?.label.value,
  );
  const excluded = resolved?.exported === false;
  const parts = [
    scribble?.title ?? id,
    status?.label,
    label?.label,
    excluded ? 'excluded from export' : undefined,
  ].filter((part): part is string => part !== undefined && part !== '');
  return {
    text: parts.join(' · '),
    color: excluded
      ? 'disabledForeground'
      : (label?.color ?? 'editorCodeLens.foreground'),
  };
}
