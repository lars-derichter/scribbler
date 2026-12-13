import * as vscode from 'vscode';

/**
 * Settings Scribbler keeps in a project's own `.vscode/settings.json`, so
 * they apply in that project and nowhere else. VS Code writes the file
 * (merging, comments kept); Scribbler's own write rules don't come into it.
 */

/**
 * Whether the project's settings file can hold window settings (theme,
 * layout, Zen). Only when the folder is opened on its own: in a
 * `.code-workspace` VS Code applies just the resource and language settings
 * of each folder, and Scribbler won't write the others to the workspace file,
 * where they would change every folder in it.
 */
export function windowSettingsApply(): boolean {
  return vscode.workspace.workspaceFile === undefined;
}

/** Where a project's settings go: the folder, or the window's only folder. */
function target(): vscode.ConfigurationTarget {
  return windowSettingsApply()
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.WorkspaceFolder;
}

function configuration(
  folder: vscode.Uri,
  language: string | undefined,
): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(
    undefined,
    language ? { uri: folder, languageId: language } : folder,
  );
}

/**
 * The value `key` has in the project's own settings (for `language`: in its
 * `[language]` block), or undefined when the project doesn't set it.
 */
export function projectValue(
  folder: vscode.Uri,
  key: string,
  language?: string,
): unknown {
  const inspected = configuration(folder, language).inspect(key);
  if (!inspected) {
    return undefined;
  }
  if (language) {
    return windowSettingsApply()
      ? (inspected.workspaceFolderLanguageValue ??
          inspected.workspaceLanguageValue)
      : inspected.workspaceFolderLanguageValue;
  }
  return windowSettingsApply()
    ? (inspected.workspaceFolderValue ?? inspected.workspaceValue)
    : inspected.workspaceFolderValue;
}

/**
 * Sets `key` in the project's own settings (for `language`: in its
 * `[language]` block); undefined removes it.
 */
export async function setProjectValue(
  folder: vscode.Uri,
  key: string,
  value: unknown,
  language?: string,
): Promise<void> {
  await configuration(folder, language).update(
    key,
    value,
    target(),
    language !== undefined,
  );
}
