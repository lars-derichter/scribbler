import * as vscode from 'vscode';
import { findMarks, isChange, markAt } from '../../core/critic';
import { LINK_SELECTOR, linkProject } from '../links/linkDocuments';
import type { ProjectManager } from '../project/projectManager';

/**
 * On a CriticMarkup mark in a scribble or Scroll, the light bulb offers
 * Accept Change and Reject Change for a suggested change, Resolve Comment
 * for a comment or highlight. They run the commands with the document
 * and the mark's offset, read now.
 */
export class ReviewCodeActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];
  static readonly selector = LINK_SELECTOR;

  constructor(private readonly manager: ProjectManager) {}

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range,
  ): vscode.CodeAction[] {
    const where = linkProject(this.manager, document);
    if (!where) {
      return [];
    }
    const text = document.getText();
    const mark = markAt(
      findMarks(text, { frontMatter: !where.scroll }).marks,
      document.offsetAt(range.start),
    );
    if (!mark) {
      return [];
    }
    const action = (title: string, command: string, preferred = false) => {
      const codeAction = new vscode.CodeAction(
        title,
        vscode.CodeActionKind.QuickFix,
      );
      codeAction.isPreferred = preferred;
      codeAction.command = {
        command,
        title,
        arguments: [document.uri.toString(), mark.start],
      };
      return codeAction;
    };
    return isChange(mark)
      ? [
          action('Accept Change', 'scribbler.acceptChange'),
          action('Reject Change', 'scribbler.rejectChange'),
        ]
      : [action('Resolve Comment', 'scribbler.resolveComment')];
  }
}
