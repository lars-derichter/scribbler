import * as vscode from 'vscode';
import { ClickTracker } from '../core/clicks';
import {
  registerCompositeCommands,
  segmentUnderCursor,
} from './commands/compositeCommands';
import { registerExportCommands } from './commands/exportCommands';
import { registerFileCommands } from './commands/fileCommands';
import { registerGitCommands } from './commands/gitCommands';
import { registerImportCommands } from './commands/importCommands';
import { registerLinkCommands } from './commands/linkCommands';
import { registerMergeCommands } from './commands/mergeCommands';
import { registerMetadataCommands } from './commands/metadataCommands';
import {
  registerOpenCommands,
  registerScrollFollow,
} from './commands/openCommands';
import { registerOrderCommands } from './commands/orderCommands';
import { registerOutlineCommands } from './commands/outlineCommands';
import { registerProjectCommands } from './commands/projectCommands';
import { registerSetupCommands } from './commands/setupCommands';
import { Typewriter } from './focus/typewriter';
import { offerProjectFonts } from './setup/writingSetup';
import { showOutlineOnFirstOpen } from './outline/firstOpen';
import { Zen } from './focus/zen';
import { registerScribbleCommands } from './commands/scribbleCommands';
import { registerCloneCommands } from './commands/cloneCommands';
import { registerConnectCommands } from './commands/connectCommands';
import { registerRemoteCommands } from './commands/remoteCommands';
import { registerReviewCommands } from './commands/reviewCommands';
import { registerWordReviewCommands } from './commands/wordReviewCommands';
import { registerSavePointCommands } from './commands/savePointCommands';
import { registerSectionCommands } from './commands/sectionCommands';
import { registerSplitCommands } from './commands/splitCommands';
import { registerUndoCommands } from './commands/undoCommands';
import { registerVersionCommands } from './commands/versionCommands';
import { GitFeature } from './git/gitFeature';
import { GitStatusBar } from './git/gitStatusBar';
import { gitHost, sweepTempFolders } from './git/runner';
import { TEST_GIT_ENV } from '../core/git/env';
import { outerRepositories } from './git/outerRepository';
import { ExportsView } from './export/exportsView';
import { lookForWord } from './export/openers';
import { SAVE_POINTS_VIEW, SavePointsProvider } from './git/savePointsView';
import {
  VERSION_SCHEME,
  VersionContentProvider,
  VersionDiffContext,
} from './git/versions';
import { InspectorView } from './inspector/inspectorView';
import { LinkUpkeep } from './links/linkUpkeep';
import { WikilinkProviders } from './links/wikilinkProviders';
import { OutlineView } from './outline/outlineView';
import { ProjectManager } from './project/projectManager';
import { CriticDecorations } from './review/criticDecorations';
import { ReviewCodeActions } from './review/reviewCodeActions';
import { ReviewView } from './review/reviewView';
import { FakeGitHub } from './git/fakeGitHub';
import { type GitHubClient, signInSource, vscodeGitHub } from './git/github';
import { registerCanUndoContext, UndoStore } from './project/undo';
import { QueuedPrompter, windowPrompter } from './prompts';
import type { Services } from './services';
import { SessionTracker, WordCountStatusBar } from './statusBar';
import { createTestApi, recordingLog, type TestApi } from './testApi';

export async function activate(
  context: vscode.ExtensionContext,
): Promise<TestApi | undefined> {
  const { version } = context.extension.packageJSON as { version: string };
  const testMode = context.extensionMode === vscode.ExtensionMode.Test;
  const prompter = testMode ? new QueuedPrompter() : windowPrompter;
  const manager = new ProjectManager();
  const links = new LinkUpkeep();
  const outline = new OutlineView(manager, links, testMode);
  // One output channel for the whole extension: export results, refused
  // Inspector messages.
  const channel = vscode.window.createOutputChannel('Scribbler', {
    log: true,
  });
  const log = testMode ? recordingLog(channel) : channel;
  // Folders that earlier sessions' save points could not remove.
  void sweepTempFolders(log);
  const github: GitHubClient = testMode ? new FakeGitHub() : vscodeGitHub;
  const git = new GitFeature(
    manager,
    gitHost(
      log,
      testMode ? TEST_GIT_ENV : [],
      signInSource(() => github, context.globalStorageUri),
    ),
    log,
    outerRepositories(context.workspaceState, prompter),
  );
  const exports = new ExportsView(manager);
  const review = new ReviewView(manager);
  const savePoints = new SavePointsProvider(manager, git);
  const savePointsView = vscode.window.createTreeView(SAVE_POINTS_VIEW, {
    treeDataProvider: savePoints,
  });
  context.subscriptions.push(
    manager,
    outline,
    log,
    git,
    exports,
    review,
    savePoints,
    savePointsView,
    vscode.workspace.registerTextDocumentContentProvider(
      VERSION_SCHEME,
      new VersionContentProvider(manager, git),
    ),
    new VersionDiffContext(),
  );
  const undo = new UndoStore();
  context.subscriptions.push(undo, registerCanUndoContext(manager, undo));
  const services: Services = {
    context,
    manager,
    prompter,
    outline,
    exports,
    review,
    undo,
    log,
    git,
    github,
    links,
    testMode,
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('scribbler.hello', () => {
      // Not awaited: the message promise only settles when the user dismisses
      // it, and the command should return right away.
      void vscode.window.showInformationMessage(`Scribbler ${version}`);
      return version;
    }),
  );
  registerProjectCommands(services);
  registerSetupCommands(services);
  new Typewriter(services, new Zen(services));
  offerProjectFonts(services);
  showOutlineOnFirstOpen(services);
  registerOutlineCommands(services);
  // Tests set the time of clicks; everyone else gets the real clock.
  let clock = Date.now;
  registerOpenCommands(services, new ClickTracker(() => clock()));
  const scribbleActions = registerScribbleCommands(services);
  registerOrderCommands(services);
  registerSectionCommands(services);
  registerFileCommands(services);
  registerMetadataCommands(services);
  registerLinkCommands(services);
  registerSplitCommands(services);
  registerMergeCommands(services);
  registerUndoCommands(services);
  registerImportCommands(services);
  registerExportCommands(services);
  lookForWord(testMode);
  registerGitCommands(services);
  registerSavePointCommands(services);
  registerRemoteCommands(services);
  registerConnectCommands(services);
  registerCloneCommands(services);
  registerVersionCommands(services);
  registerReviewCommands(services);
  registerWordReviewCommands(services);
  const composites = registerCompositeCommands(services, scribbleActions);
  const segment = (editor: vscode.TextEditor) =>
    segmentUnderCursor(services, composites.files, editor);
  registerScrollFollow(services, segment);
  outline.setScrollSegment(segment);
  const inspector = new InspectorView(
    context.extensionUri,
    manager,
    outline,
    scribbleActions,
    testMode,
    log,
  );
  const statusBar = new WordCountStatusBar(
    manager,
    new SessionTracker(context.workspaceState),
    inspector,
  );
  const gitStatusBar = new GitStatusBar(manager, git);
  const critic = new CriticDecorations(manager);
  context.subscriptions.push(
    inspector,
    statusBar,
    gitStatusBar,
    new WikilinkProviders(manager),
    critic,
    vscode.languages.registerCodeActionsProvider(
      ReviewCodeActions.selector,
      new ReviewCodeActions(manager),
      { providedCodeActionKinds: ReviewCodeActions.kinds },
    ),
  );

  await manager.start();
  await vscode.commands.executeCommand('setContext', 'scribbler.ready', true);

  return prompter instanceof QueuedPrompter
    ? createTestApi(
        {
          manager,
          prompter,
          outline,
          inspector,
          statusBar,
          git,
          exports,
          savePoints,
          gitStatusBar,
          composites,
          critic,
          review,
          github: github as FakeGitHub,
          undo,
        },
        (now) => {
          clock = now ?? Date.now;
        },
      )
    : undefined;
}

export function deactivate(): void {
  // Disposables live in context.subscriptions.
}
