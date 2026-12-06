import * as vscode from 'vscode';

/** An expected problem: shown to the user, never rethrown. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly actions: { title: string; run: () => unknown }[] = [],
    /** `error` when the user must act to keep their work safe. */
    readonly level: 'warning' | 'error' = 'warning',
  ) {
    super(message);
  }
}

/** Every message shown, newest last; read by e2e tests. */
export const shownMessages: { level: string; text: string }[] = [];

function show(
  level: 'info' | 'warning' | 'error',
  text: string,
  actions: { title: string; run: () => unknown }[] = [],
): void {
  shownMessages.push({ level, text });
  const titles = actions.map((action) => action.title);
  const promise =
    level === 'info'
      ? vscode.window.showInformationMessage(text, ...titles)
      : level === 'warning'
        ? vscode.window.showWarningMessage(text, ...titles)
        : vscode.window.showErrorMessage(text, ...titles);
  // Not awaited: the promise only settles when the message is dismissed.
  void promise.then((picked) => {
    void actions.find((action) => action.title === picked)?.run();
  });
}

export function showInfo(
  text: string,
  actions?: { title: string; run: () => unknown }[],
): void {
  show('info', text, actions);
}

export function showWarning(
  text: string,
  actions?: { title: string; run: () => unknown }[],
): void {
  show('warning', text, actions);
}

export function showError(
  text: string,
  actions?: { title: string; run: () => unknown }[],
): void {
  show('error', text, actions);
}

/** A short-lived status bar message, for outcomes that need no action. */
export function showStatus(text: string): void {
  shownMessages.push({ level: 'status', text });
  vscode.window.setStatusBarMessage(text, 5000);
}

/**
 * Runs a command body: a UserError is shown at its level (a warning unless
 * it says otherwise), anything else as an error. In test mode unexpected errors are rethrown so tests fail.
 */
export async function guard<T>(
  rethrow: boolean,
  body: () => Promise<T> | T,
): Promise<T | undefined> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof UserError) {
      show(error.level, error.message, error.actions);
      return undefined;
    }
    const message = error instanceof Error ? error.message : String(error);
    showError(`Scribbles: ${message}`);
    if (rethrow) {
      throw error;
    }
    return undefined;
  }
}
