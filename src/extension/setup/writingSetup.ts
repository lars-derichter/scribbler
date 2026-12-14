import * as vscode from 'vscode';
import type { Choice } from '../../core/choices';
import {
  fontOfStack,
  isSerifStack,
  WRITING_FONTS,
  type WritingFont,
  wrapColumn,
} from '../../core/fonts';
import { DEFAULT_WRAP } from '../../core/manifest';
import {
  isProseMarkdownlint,
  MARKDOWNLINT_FILE,
  MARKDOWNLINT_FILES,
  PROSE_MARKDOWNLINT,
} from '../../core/markdownlintConfig';
import {
  addRecommendations,
  EXTENSIONS_FILE,
  missingExtensions,
  removeRecommendations,
} from '../../core/recommendations';
import {
  CSPELL_FILE,
  CSPELL_FILES,
  DICTIONARY_EXTENSIONS,
  dictionaryExtensions,
  readSpellingLanguage,
  setSpellingLanguage,
  SPELLING_LANGUAGES,
  spellingLanguageFor,
} from '../../core/spellingConfig';
import { CENTRED } from '../../core/typewriter';
import {
  DEFAULT_FONT_SIZE,
  FONT_SIZES,
  groupSettings,
  LAYOUT_GROUPS,
  type LayoutGroupId,
  MARKDOWNLINT_EXTENSION,
  offersTheme,
  possibleSettings,
  SETUP_RECOMMENDATIONS,
  type SettingScope,
  setupSettings,
  THEME_EXTENSION,
  themeChoices,
  themeOf,
  type ThemeId,
  type TypefaceId,
  writtenBySetup,
} from '../../core/writingSetup';
import {
  fontInstalled,
  installWithProgress,
  offerFont,
} from '../fonts/fontInstaller';
import {
  assertWritable,
  exists,
  readText,
  readTextToRewrite,
  writeSettingsFile,
  writeTextAtomic,
} from '../fsUtil';
import { extensionInstalled, installExtensions } from './extensionInstaller';
import { showInfo, showWarning } from '../notify';
import type { Project } from '../project/project';
import type { Services } from '../services';
import {
  projectValue,
  setProjectValue,
  windowSettingsApply,
} from '../settings/folderSettings';

const TITLE = 'Set Up Writing Environment';
const STEPS = 7;
const KEEP = 'keep';
const OTHER = 'other';
const SKIP = 'skip';
const INSTALL = 'install';
const LATER = 'later';

function language(scope: SettingScope): string | undefined {
  return scope === 'markdown' ? 'markdown' : undefined;
}

/** The project's own value of a setup setting. */
function current(project: Project, key: string, scope: SettingScope): unknown {
  return projectValue(project.folder.uri, key, language(scope));
}

/** The writing font the project's scribbles use, if it is one. */
function projectFont(project: Project): WritingFont | undefined {
  return fontOfStack(current(project, 'editor.fontFamily', 'markdown'));
}

/** A choice for each catalogue font, saying which ones need a download. */
async function fontChoices(project: Project): Promise<Choice[]> {
  const font = projectFont(project);
  const choices: Choice[] = [];
  for (const each of WRITING_FONTS) {
    choices.push({
      id: each.id,
      label: each.family,
      description: (await fontInstalled(each))
        ? each.description
        : `${each.description}; Scribbler downloads it`,
      current: font?.id === each.id,
    });
  }
  return choices;
}

/**
 * Asks for a typeface and writes it for scribbles in `project`, moving the
 * wrap column with it when the project wraps at a column. Offers to
 * install a catalogue font this computer lacks.
 */
export async function changeFont(
  services: Services,
  project: Project,
): Promise<void> {
  const choices = await fontChoices(project);
  choices.push({ id: OTHER, label: 'Other installed font…' });
  const picked = await services.prompter.pick(choices, {
    title: 'Change Font',
    placeHolder: 'Typeface for scribbles in this project',
  });
  if (!picked) {
    return;
  }
  let stack: string;
  let chosen: WritingFont | undefined;
  if (picked.id === OTHER) {
    const name = await services.prompter.input({
      title: 'Change Font',
      prompt: 'Font family, as installed (fallbacks after commas)',
      placeHolder: 'Charter, serif',
      validateInput: (value) =>
        value.trim() === '' ? 'Enter a font family.' : undefined,
    });
    if (name === undefined) {
      return;
    }
    stack = name.trim();
  } else {
    chosen = WRITING_FONTS.find((each) => each.id === picked.id);
    if (!chosen) {
      return;
    }
    stack = chosen.stack;
  }
  await setProjectValue(
    project.folder.uri,
    'editor.fontFamily',
    stack,
    'markdown',
  );
  await moveWrapColumn(project, project.manifest?.wrap ?? DEFAULT_WRAP);
  if (chosen && !(await fontInstalled(chosen))) {
    await offerFont(services, chosen);
  }
}

/**
 * Sets the `[markdown] editor.wordWrapColumn` the setup wrote to match
 * `wrap` and the project's font; does nothing when there is none.
 */
export async function moveWrapColumn(
  project: Project,
  wrap: number,
): Promise<void> {
  const column = current(project, 'editor.wordWrapColumn', 'markdown');
  if (typeof column !== 'number') {
    return;
  }
  const serif = isSerifStack(
    vscode.workspace
      .getConfiguration('editor', {
        uri: project.folder.uri,
        languageId: 'markdown',
      })
      .get('fontFamily'),
  );
  const wanted = wrapColumn(wrap, serif);
  if (column !== wanted) {
    await setProjectValue(
      project.folder.uri,
      'editor.wordWrapColumn',
      wanted,
      'markdown',
    );
  }
}

/** Whether the project holds any setting the setup writes. */
function hasSetup(project: Project): boolean {
  return uniqueSettings().some((setting) => {
    const value = current(project, setting.key, setting.scope);
    return (
      value !== undefined && writtenBySetup(setting.key, setting.scope, value)
    );
  });
}

/** Every key and scope the setup can write, once each. */
function uniqueSettings(): { key: string; scope: SettingScope }[] {
  const seen = new Set<string>();
  const unique: { key: string; scope: SettingScope }[] = [];
  for (const { key, scope } of possibleSettings()) {
    if (!seen.has(`${scope}:${key}`)) {
      seen.add(`${scope}:${key}`);
      unique.push({ key, scope });
    }
  }
  return unique;
}

/** Whether the project holds the first setting of a layout group. */
function groupPresent(project: Project, id: LayoutGroupId): boolean {
  const [first] = groupSettings(id, { wrap: DEFAULT_WRAP, serif: false });
  return (
    first !== undefined &&
    current(project, first.key, first.scope) !== undefined
  );
}

/**
 * The first file of `names` in `folder` other than `own`, if any: a config
 * of the writer's own that Scribbler leaves alone. Names are compared as
 * the folder lists them, since `cSpell.json` would find `cspell.json` on a
 * disk that ignores case.
 */
async function otherConfig(
  folder: vscode.Uri,
  names: readonly string[],
  own: string | undefined,
): Promise<string | undefined> {
  const present = new Set(
    (await vscode.workspace.fs.readDirectory(folder)).map(([name]) => name),
  );
  return names.find((name) => name !== own && present.has(name));
}

/**
 * Asks how to set VS Code up for writing in `project` and writes it to the
 * project: settings, `cspell.json`, `.markdownlint.jsonc` and extension
 * recommendations, and installs the recommended extensions this computer
 * lacks when the writer agrees. Nothing is written or installed when any
 * question is cancelled. A
 * second run starts from what the project has and replaces it. True when
 * it was written.
 */
export async function runWritingSetup(
  services: Services,
  project: Project,
): Promise<boolean> {
  const { prompter } = services;
  const folder = project.folder.uri;
  const rerun = hasSetup(project);
  const step = (n: number) => `${TITLE} (${n}/${STEPS})`;

  // 1. Typeface.
  const typefaces = await fontChoices(project);
  typefaces.push({
    id: KEEP,
    label: 'Keep my font',
    current: rerun && !projectFont(project),
  });
  const typeface = await prompter.pick(typefaces, {
    title: step(1),
    placeHolder: 'Typeface for scribbles',
  });
  if (!typeface) {
    return false;
  }

  // 2. Size.
  const size = current(project, 'editor.fontSize', 'markdown');
  const sizes = await prompter.pick(
    FONT_SIZES.map((each) => ({
      id: String(each),
      label: `${each} px`,
      current: (typeof size === 'number' ? size : DEFAULT_FONT_SIZE) === each,
    })),
    { title: step(2), placeHolder: 'Font size for scribbles' },
  );
  if (!sizes) {
    return false;
  }

  // 3. Layout. Window settings apply only with the folder open on its own.
  const windowOk = windowSettingsApply();
  const groups = LAYOUT_GROUPS.filter((group) => windowOk || !group.window);
  const pickedGroups = await prompter.pickMany(
    groups.map((group) => ({
      id: group.id,
      label: group.label,
      detail: group.detail,
      current: rerun ? groupPresent(project, group.id) : group.preselected,
    })),
    { title: step(3), placeHolder: 'What to change for writing' },
  );
  if (!pickedGroups) {
    return false;
  }

  // 4. Theme, a window setting.
  const autoDetect =
    vscode.workspace
      .getConfiguration('window')
      .get<boolean>('autoDetectColorScheme') === true;
  let theme: ThemeId = KEEP;
  if (windowOk) {
    const now = themeOf((key) => current(project, key, 'window'), autoDetect);
    const picked = await prompter.pick(
      themeChoices(autoDetect).map((choice) => ({
        ...choice,
        current: choice.id === now,
      })),
      { title: step(4), placeHolder: 'Colour theme in this project' },
    );
    if (!picked) {
      return false;
    }
    theme = picked.id as ThemeId;
  }

  // 5. Spelling, unless the project has a cspell config of another name.
  const cspellUri = vscode.Uri.joinPath(folder, CSPELL_FILE);
  const otherCspell = await otherConfig(folder, CSPELL_FILES, CSPELL_FILE);
  let spelling: string | undefined;
  if (!otherCspell) {
    const existing = (await exists(cspellUri))
      ? readSpellingLanguage(await readText(cspellUri))
      : undefined;
    const fallback =
      existing ?? spellingLanguageFor(project.manifest?.metadata.lang) ?? 'en';
    const languages: Choice[] = SPELLING_LANGUAGES.map((each) => ({
      id: each.id,
      label: each.label,
      description: each.id,
      current: each.id === fallback,
    }));
    if (!languages.some((choice) => choice.current)) {
      languages.unshift({ id: fallback, label: fallback, current: true });
    }
    languages.push(
      { id: OTHER, label: 'Other…', description: 'A cspell language code' },
      { id: SKIP, label: 'No spelling language' },
    );
    const picked = await prompter.pick(languages, {
      title: step(5),
      placeHolder: 'Spelling language (cspell.json)',
    });
    if (!picked) {
      return false;
    }
    if (picked.id === OTHER) {
      const code = await prompter.input({
        title: step(5),
        prompt: 'cspell language code, or several separated by commas',
        placeHolder: 'nl,en-GB',
        validateInput: (value) =>
          /^\s*[A-Za-z]{2,3}(-[A-Za-z]{2,4})?(\s*,\s*[A-Za-z]{2,3}(-[A-Za-z]{2,4})?)*\s*$/.test(
            value,
          )
            ? undefined
            : 'Enter a language code such as en, en-GB or nl.',
      });
      if (code === undefined) {
        return false;
      }
      spelling = code.replace(/\s+/g, '');
    } else if (picked.id !== SKIP) {
      spelling = picked.id;
    }
  }

  // 6. Recommendations.
  const recommendations = [
    ...SETUP_RECOMMENDATIONS,
    ...dictionaryExtensions(spelling ?? '').map((id) => ({
      id,
      label: id.replace('streetsidesoftware.code-spell-checker-', ''),
      detail: 'The dictionary for the spelling language',
    })),
  ];
  const pickedRecommendations = await prompter.pickMany(
    recommendations.map((each) => ({
      id: each.id,
      label: each.label,
      detail: each.detail,
      current: true,
    })),
    {
      title: step(6),
      placeHolder: 'Extensions VS Code offers to anyone who opens the project',
    },
  );
  if (!pickedRecommendations) {
    return false;
  }

  // 7. Install the recommendations this computer lacks.
  const missing = missingExtensions(
    pickedRecommendations.map((choice) => choice.id),
    extensionInstalled,
  ).map((id) => {
    const recommendation = recommendations.find((each) => each.id === id);
    const label = recommendation?.label ?? id;
    return {
      id,
      label: DICTIONARY_EXTENSIONS.includes(id) ? `${label} dictionary` : label,
    };
  });
  let toInstall: typeof missing = [];
  if (missing.length > 0) {
    const count =
      missing.length === 1
        ? 'the extension'
        : `the ${missing.length} extensions`;
    const install = await prompter.pick(
      [
        {
          id: INSTALL,
          label: 'Install now',
          detail: missing.map((each) => each.label).join(', '),
          current: true,
        },
        {
          id: LATER,
          label: 'Not now',
          detail: 'VS Code offers them the next time the project opens',
        },
      ],
      {
        title: step(7),
        placeHolder: `Install ${count} you don't have yet?`,
      },
    );
    if (!install) {
      return false;
    }
    if (install.id === INSTALL) {
      toInstall = missing;
    }
  }

  // Write the settings. One the setup wrote before and that is not picked
  // this time goes, unless the writer changed it.
  // While typewriter scrolling is on, the top padding is its own: turning
  // it off gives the setup's back.
  const typewriterOn =
    current(project, 'editor.cursorSurroundingLines', 'markdown') === CENTRED;
  const settings = setupSettings({
    typeface: typeface.id as TypefaceId,
    keptSerif: isSerifStack(
      vscode.workspace
        .getConfiguration('editor', { uri: folder, languageId: 'markdown' })
        .get('fontFamily'),
    ),
    size: Number(sizes.id),
    groups: pickedGroups.map((choice) => choice.id as LayoutGroupId),
    theme,
    autoDetect,
    wrap: project.manifest?.wrap ?? DEFAULT_WRAP,
  }).filter(
    (setting) =>
      (windowOk || setting.scope !== 'window') &&
      !(typewriterOn && setting.key === 'editor.padding.top'),
  );
  const writing = new Set(settings.map((each) => `${each.scope}:${each.key}`));
  for (const { key, scope } of uniqueSettings()) {
    if (writing.has(`${scope}:${key}`) || (scope === 'window' && !windowOk)) {
      continue;
    }
    const value = current(project, key, scope);
    if (value !== undefined && writtenBySetup(key, scope, value)) {
      await setProjectValue(folder, key, undefined, language(scope));
    }
  }
  for (const setting of settings) {
    await setProjectValue(
      folder,
      setting.key,
      setting.value,
      language(setting.scope),
    );
  }

  if (spelling) {
    const before = (await exists(cspellUri))
      ? await readTextToRewrite(cspellUri)
      : undefined;
    await writeTextAtomic(
      cspellUri,
      (before?.bom ?? '') + setSpellingLanguage(before?.text, spelling),
      folder,
    );
  }

  const picked = pickedRecommendations.map((choice) => choice.id);
  if (picked.length > 0) {
    const extensionsUri = vscode.Uri.joinPath(
      folder,
      ...EXTENSIONS_FILE.split('/'),
    );
    const before = (await exists(extensionsUri))
      ? (await readTextToRewrite(extensionsUri)).text
      : undefined;
    const after = addRecommendations(before, picked);
    if (after !== before) {
      await writeSettingsFile(extensionsUri, after, folder);
    }
  }

  const markdownlintWanted =
    picked.includes(MARKDOWNLINT_EXTENSION) ||
    extensionInstalled(MARKDOWNLINT_EXTENSION);
  if (
    markdownlintWanted &&
    !(await otherConfig(folder, MARKDOWNLINT_FILES, undefined))
  ) {
    await writeTextAtomic(
      vscode.Uri.joinPath(folder, MARKDOWNLINT_FILE),
      PROSE_MARKDOWNLINT,
      folder,
    );
  }

  if (toInstall.length > 0) {
    const { failed, error } = await installExtensions(toInstall);
    if (failed.length > 0) {
      showWarning(
        `Scribbler couldn't install ${failed.join(', ')}: ${error ?? 'unknown error'}. VS Code offers them the next time the project opens.`,
      );
    }
  }

  const notes: string[] = [];
  if (!windowOk) {
    notes.push(
      'The theme, the quiet window and Zen mode were left out: VS Code applies them only with the project folder open on its own, not in a workspace of several folders.',
    );
  }
  if (otherCspell) {
    notes.push(
      `The spelling language was left as it is in ${otherCspell}, which Scribbler doesn't change.`,
    );
  }
  showInfo(
    [`Set up VS Code for writing in '${project.title}'.`, ...notes].join(' '),
  );

  const chosenFont = WRITING_FONTS.find((each) => each.id === typeface.id);
  if (chosenFont && !(await fontInstalled(chosenFont))) {
    await offerFont(services, chosenFont);
  }
  if (
    offersTheme(
      theme,
      extensionInstalled(THEME_EXTENSION),
      missing.map((each) => each.id),
    )
  ) {
    const install = 'Install Scribbler Theme';
    const answer = await prompter.offer({
      message: 'Scribbler Theme is not installed, so VS Code keeps your theme.',
      actions: [install],
    });
    if (answer === install) {
      await vscode.commands.executeCommand(
        'workbench.extensions.installExtension',
        THEME_EXTENSION,
      );
    }
  }
  return true;
}

/**
 * Takes out what the setup wrote: its settings where they still hold a
 * value it writes, its recommendations, and `.markdownlint.jsonc` while it
 * is unchanged. `cspell.json` stays: it holds the writer's own words. It
 * keeps no record, so it works on any computer the project is on.
 */
export async function removeWritingSetup(project: Project): Promise<void> {
  const folder = project.folder.uri;
  const windowOk = windowSettingsApply();
  let removed = 0;
  for (const { key, scope } of uniqueSettings()) {
    if (scope === 'window' && !windowOk) {
      continue;
    }
    const value = current(project, key, scope);
    if (value !== undefined && writtenBySetup(key, scope, value)) {
      await setProjectValue(folder, key, undefined, language(scope));
      removed++;
    }
  }

  const extensionsUri = vscode.Uri.joinPath(
    folder,
    ...EXTENSIONS_FILE.split('/'),
  );
  if (await exists(extensionsUri)) {
    const before = (await readTextToRewrite(extensionsUri)).text;
    const after = removeRecommendations(before, [
      ...SETUP_RECOMMENDATIONS.map((each) => each.id),
      ...DICTIONARY_EXTENSIONS,
    ]);
    if (after !== before) {
      await writeSettingsFile(extensionsUri, after, folder);
      removed++;
    }
  }

  const markdownlint = vscode.Uri.joinPath(folder, MARKDOWNLINT_FILE);
  if (
    (await exists(markdownlint)) &&
    isProseMarkdownlint(await readText(markdownlint))
  ) {
    await assertWritable(markdownlint, folder);
    await vscode.workspace.fs.delete(markdownlint);
    removed++;
  }

  if (removed === 0) {
    showInfo(`'${project.title}' has no writing setup to remove.`);
    return;
  }
  showInfo(`Removed the writing setup from '${project.title}'.`, [
    {
      title: 'Set Up Again',
      run: () =>
        vscode.commands.executeCommand(
          'scribbler.setUpWritingEnvironment',
          folder,
        ),
    },
  ]);
}

/** Font offers made this session, by font id: once is enough. */
const offered = new Set<string>();
/** `globalState` key: the fonts the writer said Don't Ask Again for. */
const DONT_ASK = 'scribbler.fonts.dontAsk';
let fontAnswers: vscode.Memento | undefined;

/**
 * For tests: forgets this session's offers, as a new session would, and
 * with `declined` the Don't Ask Again answers too.
 */
export async function resetFontOffers(declined: boolean): Promise<void> {
  offered.clear();
  if (declined) {
    await fontAnswers?.update(DONT_ASK, undefined);
  }
}

/**
 * Watches projects open: when one writes its scribbles in a catalogue font
 * this computer lacks, offers to install it. A co-author, or the writer's
 * second computer, gets the font the first time the project opens there.
 */
export function offerProjectFonts(services: Services): void {
  fontAnswers = services.context.globalState;
  const seen = new Set<string>();
  const check = () => {
    const open = new Set(services.manager.list().map((each) => each.key));
    for (const key of seen) {
      if (!open.has(key)) {
        seen.delete(key);
      }
    }
    for (const project of services.manager.list()) {
      if (seen.has(project.key)) {
        continue;
      }
      seen.add(project.key);
      offerProjectFont(services, project).catch((error: unknown) =>
        services.log.error(
          `Could not offer the project's font: ${String(error)}`,
        ),
      );
    }
  };
  services.context.subscriptions.push(services.manager.onDidChange(check));
  check();
}

async function offerProjectFont(
  services: Services,
  project: Project,
): Promise<void> {
  const font = projectFont(project);
  if (!font || offered.has(font.id)) {
    return;
  }
  const { globalState } = services.context;
  const declined = globalState.get<string[]>(DONT_ASK) ?? [];
  if (declined.includes(font.id) || (await fontInstalled(font))) {
    return;
  }
  offered.add(font.id);
  const install = 'Download and Install';
  const never = "Don't Ask Again";
  const answer = await services.prompter.offer({
    message: `'${project.title}' writes in ${font.family}, which isn't installed on this computer. Scribbler can download it (free, SIL Open Font License) and install it for your user account.`,
    actions: [install, 'Not Now', never],
  });
  if (answer === install) {
    await installWithProgress(font).catch((error: unknown) =>
      showWarning(
        `Scribbler couldn't install ${font.family}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  } else if (answer === never) {
    await globalState.update(DONT_ASK, [...declined, font.id]);
  }
}
