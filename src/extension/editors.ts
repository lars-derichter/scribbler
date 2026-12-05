import * as vscode from 'vscode';

/** Opens a file in an editor, optionally with the cursor on `cursorLine`. */
export async function openFile(
  uri: vscode.Uri,
  options: {
    cursorLine?: number;
    preview?: boolean;
    preserveFocus?: boolean;
  } = {},
): Promise<vscode.TextEditor> {
  const showOptions: vscode.TextDocumentShowOptions = {
    preview: options.preview,
    preserveFocus: options.preserveFocus,
  };
  if (options.cursorLine !== undefined) {
    const position = new vscode.Position(options.cursorLine, 0);
    showOptions.selection = new vscode.Range(position, position);
  }
  return vscode.window.showTextDocument(uri, showOptions);
}
