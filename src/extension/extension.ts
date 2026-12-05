import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  const { version } = context.extension.packageJSON as { version: string };

  context.subscriptions.push(
    vscode.commands.registerCommand('scribbles.hello', () => {
      // Not awaited: the message promise only settles when the user dismisses
      // it, and the command should return right away.
      void vscode.window.showInformationMessage(`Scribbles ${version}`);
      return version;
    }),
  );
}

export function deactivate(): void {
  // Nothing to clean up yet; disposables live in context.subscriptions.
}
