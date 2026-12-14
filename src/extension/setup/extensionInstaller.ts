import * as vscode from 'vscode';

/**
 * Test hooks: a stand-in for VS Code's extensions, so tests never install
 * from the Marketplace.
 */
export const extensionHooks: {
  installed?: (id: string) => boolean;
  install?: (id: string) => Promise<void>;
} = {};

/** Whether the extension `id` is installed. */
export function extensionInstalled(id: string): boolean {
  return extensionHooks.installed
    ? extensionHooks.installed(id)
    : vscode.extensions.getExtension(id) !== undefined;
}

/**
 * Installs each extension, one after the other, with a progress
 * notification. One that fails doesn't stop the rest; the labels of those
 * that failed come back, with the first error.
 */
export async function installExtensions(
  extensions: readonly { id: string; label: string }[],
): Promise<{ failed: string[]; error?: string }> {
  const failed: string[] = [];
  let error: string | undefined;
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'Installing extensions',
    },
    async (progress) => {
      for (const each of extensions) {
        progress.report({ message: each.label });
        try {
          await (extensionHooks.install
            ? extensionHooks.install(each.id)
            : vscode.commands.executeCommand(
                'workbench.extensions.installExtension',
                each.id,
              ));
        } catch (cause) {
          failed.push(each.label);
          error ??= cause instanceof Error ? cause.message : String(cause);
        }
        progress.report({ increment: 100 / extensions.length });
      }
    },
  );
  return error === undefined ? { failed } : { failed, error };
}
