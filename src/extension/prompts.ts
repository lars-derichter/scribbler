import * as vscode from 'vscode';
import type { Choice } from '../core/choices';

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
  /**
   * An open dialog for what to import: markdown files and folders, several
   * at once, or (`folder`) one folder. Undefined when cancelled.
   */
  pickSources(options: {
    title: string;
    kind: 'filesAndFolders' | 'folder';
    defaultUri?: vscode.Uri;
  }): Promise<vscode.Uri[] | undefined>;
  /**
   * A modal message with several buttons: the title of the button picked,
   * or undefined when cancelled.
   */
  choose(options: {
    message: string;
    detail: string;
    actions: readonly string[];
  }): Promise<string | undefined>;
  /**
   * A notification (not modal) with buttons: the title of the button
   * picked, or undefined when it is closed.
   */
  offer(options: {
    message: string;
    actions: readonly string[];
  }): Promise<string | undefined>;
  /** A quick pick; the current choice is highlighted when it opens. */
  pick(
    choices: readonly Choice[],
    options: { title: string; placeHolder: string },
  ): Promise<Choice | undefined>;
  /**
   * A quick pick of several choices; the `current` ones start picked.
   * Undefined when cancelled.
   */
  pickMany(
    choices: readonly Choice[],
    options: { title: string; placeHolder: string },
  ): Promise<Choice[] | undefined>;
  /** A save dialog: the file to write. */
  saveFile(options: vscode.SaveDialogOptions): Promise<vscode.Uri | undefined>;
}

interface ChoiceItem extends vscode.QuickPickItem {
  choice: Choice;
}

function pickItem(choice: Choice): ChoiceItem {
  const item: ChoiceItem = { label: choice.label, choice };
  if (choice.description) {
    item.description = choice.description;
  }
  if (choice.detail) {
    item.detail = choice.detail;
  }
  if (choice.icon) {
    item.iconPath = new vscode.ThemeIcon(
      choice.icon,
      choice.color ? new vscode.ThemeColor(choice.color) : undefined,
    );
  }
  return item;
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
  async pickSources({ title, kind, defaultUri }) {
    const options: vscode.OpenDialogOptions = { title, openLabel: 'Import' };
    if (defaultUri) {
      options.defaultUri = defaultUri;
    }
    if (kind === 'folder') {
      return vscode.window.showOpenDialog({
        ...options,
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
      });
    }
    if (process.platform === 'darwin') {
      return vscode.window.showOpenDialog({
        ...options,
        canSelectFiles: true,
        canSelectFolders: true,
        canSelectMany: true,
      });
    }
    // On Windows and Linux a dialog picks files or folders, not both.
    const picked = await vscode.window.showQuickPick(
      [
        { label: 'Markdown Files…', folders: false },
        { label: 'Folders…', folders: true },
      ],
      { title, placeHolder: 'Import markdown files or whole folders?' },
    );
    if (!picked) {
      return undefined;
    }
    return vscode.window.showOpenDialog({
      ...options,
      canSelectFiles: !picked.folders,
      canSelectFolders: picked.folders,
      canSelectMany: true,
      ...(picked.folders ? {} : { filters: { Markdown: ['md', 'markdown'] } }),
    });
  },
  async choose({ message, detail, actions }) {
    return vscode.window.showInformationMessage(
      message,
      { modal: true, detail },
      ...actions,
    );
  },
  async offer({ message, actions }) {
    return vscode.window.showInformationMessage(message, ...actions);
  },
  pick(choices, { title, placeHolder }) {
    return new Promise((resolve) => {
      const quickPick = vscode.window.createQuickPick<ChoiceItem>();
      const items = choices.map(pickItem);
      quickPick.title = title;
      quickPick.placeholder = placeHolder;
      quickPick.items = items;
      const current = items.find((item) => item.choice.current);
      if (current) {
        quickPick.activeItems = [current];
      }
      let picked: Choice | undefined;
      quickPick.onDidAccept(() => {
        picked = quickPick.selectedItems[0]?.choice;
        quickPick.hide();
      });
      quickPick.onDidHide(() => {
        quickPick.dispose();
        resolve(picked);
      });
      quickPick.show();
    });
  },
  async pickMany(choices, { title, placeHolder }) {
    const items = choices.map((choice) => ({
      ...pickItem(choice),
      picked: choice.current === true,
    }));
    const picked = await vscode.window.showQuickPick(items, {
      title,
      placeHolder,
      canPickMany: true,
    });
    return picked?.map((item) => item.choice);
  },
  async saveFile(options) {
    return vscode.window.showSaveDialog(options);
  },
};

/** Answers prompts from a queue, for e2e tests. */
export class QueuedPrompter implements Prompter {
  private readonly answers: unknown[] = [];
  /** The prompt or message of every question asked, in order. */
  readonly asked: string[] = [];
  /** The choices of every quick pick shown, in order. */
  readonly picks: { title: string; choices: Choice[] }[] = [];
  /** The detail text of every confirmation, in order. */
  readonly details: string[] = [];

  /**
   * Queues answers: a string (or undefined to cancel) for input, a boolean
   * for confirm, a folder name for pickFolder, a Uri for pickFile and
   * saveFile, a Uri or a list of them for pickSources, a button title for
   * choose and offer, a choice id for pick, a list of choice ids for pickMany. A function is called when the question is asked,
   * and what it returns is the answer: to change things while a prompt is
   * open.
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

  async confirm(options: {
    message: string;
    detail: string;
  }): Promise<boolean> {
    this.details.push(options.detail);
    // A queued function may be async: to change things while it is open.
    return (await this.next(options.message)) === true;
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

  async pickSources(options: {
    title: string;
  }): Promise<vscode.Uri[] | undefined> {
    const answer = this.next(options.title);
    if (answer === undefined) {
      return Promise.resolve(undefined);
    }
    const uris: unknown[] = Array.isArray(answer) ? answer : [answer];
    return Promise.resolve(
      uris.map((uri) => {
        if (!(uri instanceof vscode.Uri)) {
          throw new Error('Expected a Uri or a list of Uris');
        }
        return uri;
      }),
    );
  }

  async choose(options: {
    message: string;
    detail: string;
    actions: readonly string[];
  }): Promise<string | undefined> {
    this.details.push(options.detail);
    const answer: unknown = await this.next(options.message);
    if (answer === undefined) {
      return Promise.resolve(undefined);
    }
    if (typeof answer !== 'string' || !options.actions.includes(answer)) {
      throw new Error(
        `No button ${JSON.stringify(answer)} in ${options.actions.join(', ')}`,
      );
    }
    return Promise.resolve(answer);
  }

  async offer(options: {
    message: string;
    actions: readonly string[];
  }): Promise<string | undefined> {
    const answer: unknown = await this.next(options.message);
    if (answer === undefined) {
      return Promise.resolve(undefined);
    }
    if (typeof answer !== 'string' || !options.actions.includes(answer)) {
      throw new Error(
        `No button ${JSON.stringify(answer)} in ${options.actions.join(', ')}`,
      );
    }
    return Promise.resolve(answer);
  }

  async pick(
    choices: readonly Choice[],
    options: { title: string; placeHolder: string },
  ): Promise<Choice | undefined> {
    this.picks.push({
      title: options.title,
      choices: choices.map((choice) => ({ ...choice })),
    });
    const id = this.next(options.placeHolder);
    if (id === undefined) {
      return Promise.resolve(undefined);
    }
    const choice = choices.find((candidate) => candidate.id === id);
    if (!choice) {
      throw new Error(
        `No choice '${JSON.stringify(id)}' in ${choices.map((c) => c.id).join(', ')}`,
      );
    }
    return Promise.resolve(choice);
  }

  async pickMany(
    choices: readonly Choice[],
    options: { title: string; placeHolder: string },
  ): Promise<Choice[] | undefined> {
    this.picks.push({
      title: options.title,
      choices: choices.map((choice) => ({ ...choice })),
    });
    const ids = this.next(options.placeHolder);
    if (ids === undefined) {
      return Promise.resolve(undefined);
    }
    if (!Array.isArray(ids)) {
      throw new Error(`Expected a list of choice ids, got ${typeof ids}`);
    }
    return Promise.resolve(
      ids.map((id: unknown) => {
        const choice = choices.find((candidate) => candidate.id === id);
        if (!choice) {
          throw new Error(
            `No choice '${JSON.stringify(id)}' in ${choices.map((c) => c.id).join(', ')}`,
          );
        }
        return choice;
      }),
    );
  }

  async saveFile(
    options: vscode.SaveDialogOptions,
  ): Promise<vscode.Uri | undefined> {
    const uri = this.next(options.title ?? 'save');
    return Promise.resolve(uri instanceof vscode.Uri ? uri : undefined);
  }

  private next(question: string): unknown {
    this.asked.push(question);
    if (this.answers.length === 0) {
      throw new Error(`No test answer queued for '${question}'`);
    }
    const answer = this.answers.shift();
    return typeof answer === 'function' ? (answer as () => unknown)() : answer;
  }
}
