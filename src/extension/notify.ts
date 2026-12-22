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

/** A message as shown, for e2e tests: its level, text and button titles. */
export interface ShownMessage {
  level: string;
  text: string;
  actions?: string[];
}

/** Every message shown, newest last; read by e2e tests. */
export const shownMessages: ShownMessage[] = [];

/** The buttons of shown messages, so e2e tests can press them. */
const messageActions = new WeakMap<
  ShownMessage,
  { title: string; run: () => unknown }[]
>();

/**
 * Presses the button `title` of the newest message that has one, as the
 * user would (test hook); with `startsWith`, of the newest such message
 * whose text starts with it. Resolves when its action is done.
 */
export async function pressMessageButton(
  title: string,
  startsWith = '',
): Promise<void> {
  for (let i = shownMessages.length - 1; i >= 0; i--) {
    const message = shownMessages[i] as ShownMessage;
    if (!message.text.startsWith(startsWith)) {
      continue;
    }
    const action = messageActions
      .get(message)
      ?.find((candidate) => candidate.title === title);
    if (action) {
      await runAction(action);
      return;
    }
  }
  throw new Error(
    `No message${startsWith ? ` starting '${startsWith}'` : ''} has a button '${title}'`,
  );
}

/** Runs a message button's action; problems are shown, not lost. */
function runAction(action: { run: () => unknown }): Promise<unknown> {
  return guard(false, () => action.run());
}

function show(
  level: 'info' | 'warning' | 'error',
  text: string,
  actions: { title: string; run: () => unknown }[] = [],
): void {
  const message: ShownMessage = { level, text };
  if (actions.length > 0) {
    message.actions = actions.map((action) => action.title);
    messageActions.set(message, actions);
  }
  shownMessages.push(message);
  const titles = actions.map((action) => action.title);
  const promise =
    level === 'info'
      ? vscode.window.showInformationMessage(text, ...titles)
      : level === 'warning'
        ? vscode.window.showWarningMessage(text, ...titles)
        : vscode.window.showErrorMessage(text, ...titles);
  // Not awaited: the promise only settles when the message is dismissed.
  void promise.then((picked) => {
    const action = actions.find((candidate) => candidate.title === picked);
    if (action) {
      void runAction(action);
    }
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
    showError(`Scribbler: ${message}`);
    if (rethrow) {
      throw error;
    }
    return undefined;
  }
}

/**
 * A Save button (Save All for several files) for a message that refuses
 * to act while editors have unsaved changes. It saves those editors only;
 * the writer runs the command again.
 */
export function saveAction(uris: readonly vscode.Uri[]): {
  title: string;
  run: () => Promise<void>;
} {
  return {
    title: uris.length === 1 ? 'Save' : 'Save All',
    run: async () => {
      for (const uri of uris) {
        await vscode.workspace.textDocuments
          .find((document) => document.uri.toString() === uri.toString())
          ?.save();
      }
    },
  };
}
