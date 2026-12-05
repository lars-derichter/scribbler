import * as vscode from 'vscode';

/**
 * Every question the extension asks the user goes through a Prompter, so e2e
 * tests can answer them without driving the UI.
 */
export interface Prompter {
  input(options: vscode.InputBoxOptions): Promise<string | undefined>;
  /** A modal confirmation; true when the user picks `action`. */
  confirm(options: {
    message: string;
    detail: string;
    action: string;
  }): Promise<boolean>;
  pickFolder(
    folders: readonly vscode.WorkspaceFolder[],
    placeHolder: string,
  ): Promise<vscode.WorkspaceFolder | undefined>;
  pickFile(options: vscode.OpenDialogOptions): Promise<vscode.Uri | undefined>;
}

export const windowPrompter: Prompter = {
  async input(options) {
    return vscode.window.showInputBox({ ignoreFocusOut: true, ...options });
  },
  async confirm({ message, detail, action }) {
    const answer = await vscode.window.showWarningMessage(
      message,
      { modal: true, detail },
      action,
    );
    return answer === action;
  },
  async pickFolder(folders, placeHolder) {
    const picked = await vscode.window.showQuickPick(
      folders.map((folder) => ({
        label: folder.name,
        description: vscode.workspace.asRelativePath(folder.uri),
        folder,
      })),
      { placeHolder },
    );
    return picked?.folder;
  },
  async pickFile(options) {
    const [uri] = (await vscode.window.showOpenDialog(options)) ?? [];
    return uri;
  },
};

/** Answers prompts from a queue, for e2e tests. */
export class QueuedPrompter implements Prompter {
  private readonly answers: unknown[] = [];
  /** The prompt or message of every question asked, in order. */
  readonly asked: string[] = [];

  /**
   * Queues answers: a string (or undefined to cancel) for input, a boolean
   * for confirm, a folder name for pickFolder, a Uri for pickFile.
   */
  queue(...answers: unknown[]): void {
    this.answers.push(...answers);
  }

  pending(): number {
    return this.answers.length;
  }

  async input(options: vscode.InputBoxOptions): Promise<string | undefined> {
    const answer = this.next(options.prompt ?? options.title ?? 'input');
    if (answer !== undefined && typeof answer !== 'string') {
      throw new Error(`Expected a string answer, got ${typeof answer}`);
    }
    if (answer !== undefined && options.validateInput) {
      const problem = await options.validateInput(answer);
      if (problem) {
        const text = typeof problem === 'string' ? problem : problem.message;
        throw new Error(`Invalid input '${answer}': ${text}`);
      }
    }
    return answer;
  }

  async confirm(options: { message: string }): Promise<boolean> {
    return Promise.resolve(this.next(options.message) === true);
  }

  async pickFolder(
    folders: readonly vscode.WorkspaceFolder[],
    placeHolder: string,
  ): Promise<vscode.WorkspaceFolder | undefined> {
    const name = this.next(placeHolder);
    return Promise.resolve(folders.find((folder) => folder.name === name));
  }

  async pickFile(
    options: vscode.OpenDialogOptions,
  ): Promise<vscode.Uri | undefined> {
    const uri = this.next(options.title ?? 'file');
    return Promise.resolve(uri instanceof vscode.Uri ? uri : undefined);
  }

  private next(question: string): unknown {
    this.asked.push(question);
    if (this.answers.length === 0) {
      throw new Error(`No test answer queued for '${question}'`);
    }
    return this.answers.shift();
  }
}
