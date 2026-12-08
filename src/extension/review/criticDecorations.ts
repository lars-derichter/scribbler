import * as vscode from 'vscode';
import { type CriticMark, findMarks, type Span } from '../../core/critic';
import { linkProject } from '../links/linkDocuments';
import type { ProjectManager } from '../project/projectManager';

/** How a part of a mark is drawn. */
export type CriticLook =
  'insertion' | 'deletion' | 'highlight' | 'comment' | 'delimiter';

/** One decorated range as drawn, for tests. */
export interface CriticLookRange {
  look: CriticLook;
  /** `line:character-line:character`. */
  range: string;
  /** The text it covers. */
  text: string;
}

/** How long after typing the marks are drawn again. */
const DELAY_MS = 100;

/**
 * Colours CriticMarkup in scribbles and Scrolls: insertions and the new
 * side of a substitution like inserted text in a diff, deletions and the
 * old side like removed text and struck through (so the meaning does not
 * rest on colour alone), highlights and comments each their own way, and
 * the mark characters dimmed. Colours are theme colours of their own
 * (`scribbler.critic.*`), with defaults taken from the diff editor and
 * the find highlight.
 */
export class CriticDecorations implements vscode.Disposable {
  private readonly types: Record<CriticLook, vscode.TextEditorDecorationType> =
    {
      insertion: vscode.window.createTextEditorDecorationType({
        backgroundColor: new vscode.ThemeColor(
          'scribbler.critic.insertionBackground',
        ),
        border: '1px solid',
        borderColor: new vscode.ThemeColor('scribbler.critic.insertionBorder'),
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      }),
      deletion: vscode.window.createTextEditorDecorationType({
        backgroundColor: new vscode.ThemeColor(
          'scribbler.critic.deletionBackground',
        ),
        border: '1px solid',
        borderColor: new vscode.ThemeColor('scribbler.critic.deletionBorder'),
        textDecoration: 'line-through',
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      }),
      highlight: vscode.window.createTextEditorDecorationType({
        backgroundColor: new vscode.ThemeColor(
          'scribbler.critic.highlightBackground',
        ),
        border: '1px solid',
        borderColor: new vscode.ThemeColor('scribbler.critic.highlightBorder'),
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      }),
      comment: vscode.window.createTextEditorDecorationType({
        color: new vscode.ThemeColor('scribbler.critic.commentForeground'),
        backgroundColor: new vscode.ThemeColor(
          'scribbler.critic.commentBackground',
        ),
        fontStyle: 'italic',
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      }),
      delimiter: vscode.window.createTextEditorDecorationType({
        opacity: '0.5',
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      }),
    };
  private readonly disposables: vscode.Disposable[] = [];
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** What was last drawn per document, for tests. */
  private readonly drawn = new Map<string, CriticLookRange[]>();

  constructor(private readonly manager: ProjectManager) {
    this.disposables.push(
      ...Object.values(this.types),
      vscode.window.onDidChangeVisibleTextEditors(() => this.drawAll()),
      vscode.workspace.onDidChangeTextDocument(({ document }) =>
        this.queue(document),
      ),
      manager.onDidChange(() => this.drawAll()),
      vscode.workspace.onDidCloseTextDocument((document) => {
        clearTimeout(this.timers.get(document.uri.toString()));
        this.timers.delete(document.uri.toString());
        this.drawn.delete(document.uri.toString());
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

  /** What was last drawn in a document, in order. */
  looks(uri: vscode.Uri): CriticLookRange[] {
    return this.drawn.get(uri.toString()) ?? [];
  }

  private queue(document: vscode.TextDocument): void {
    if (
      !vscode.window.visibleTextEditors.some(
        (editor) => editor.document === document,
      )
    ) {
      return;
    }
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
      this.draw(editor);
    }
  }

  private draw(editor: vscode.TextEditor): void {
    const { document } = editor;
    const where = linkProject(this.manager, document);
    const marks = where
      ? findMarks(document.getText(), { frontMatter: !where.scroll }).marks
      : [];
    if (!where && !this.drawn.has(document.uri.toString())) {
      return;
    }
    const ranges = new Map<CriticLook, vscode.Range[]>(
      (Object.keys(this.types) as CriticLook[]).map((look) => [look, []]),
    );
    const looks: CriticLookRange[] = [];
    const add = (look: CriticLook, span: Span) => {
      if (span.end <= span.start) {
        return;
      }
      const range = new vscode.Range(
        document.positionAt(span.start),
        document.positionAt(span.end),
      );
      ranges.get(look)?.push(range);
      looks.push({
        look,
        range: `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`,
        text: document.getText(range),
      });
    };
    for (const mark of marks) {
      for (const [look, span] of markLooks(mark)) {
        add(look, span);
      }
    }
    for (const [look, type] of Object.entries(this.types) as [
      CriticLook,
      vscode.TextEditorDecorationType,
    ][]) {
      editor.setDecorations(type, ranges.get(look) ?? []);
    }
    if (where) {
      this.drawn.set(document.uri.toString(), looks);
    } else {
      this.drawn.delete(document.uri.toString());
    }
  }
}

/** The parts of a mark and how each is drawn, in order. */
export function markLooks(mark: CriticMark): [CriticLook, Span][] {
  const parts: [CriticLook, Span][] = [];
  switch (mark.kind) {
    case 'insertion':
      parts.push(['insertion', mark.textSpan]);
      break;
    case 'deletion':
      parts.push(['deletion', mark.textSpan]);
      break;
    case 'substitution':
      parts.push(['deletion', mark.textSpan]);
      if (mark.replacementSpan) {
        parts.push(['insertion', mark.replacementSpan]);
      }
      break;
    case 'highlight':
      parts.push(['highlight', mark.textSpan]);
      if (mark.commentSpan) {
        parts.push(['comment', mark.commentSpan]);
      }
      break;
    case 'comment':
      parts.push(['comment', mark.textSpan]);
      break;
  }
  for (const delimiter of mark.delimiters) {
    parts.push(['delimiter', delimiter]);
  }
  return parts.sort((a, b) => a[1].start - b[1].start);
}
