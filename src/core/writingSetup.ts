import { WRITING_FONTS, wrapColumn, type WritingFont } from './fonts';

/**
 * The writing setup: VS Code settings for writing prose, written to a
 * project's own `.vscode/settings.json` so they apply in that project only.
 * The values come from the author's own writing profile. This module says
 * what to write; the extension writes it.
 */

/**
 * Where a setting goes: `markdown` in the `[markdown]` block (editor
 * settings, for scribbles only), `resource` as a plain project setting,
 * `window` as a project setting VS Code applies only in a window that has
 * the project folder open on its own.
 */
export type SettingScope = 'markdown' | 'resource' | 'window';

export interface SetupSetting {
  key: string;
  value: unknown;
  scope: SettingScope;
}

export type TypefaceId = WritingFont['id'] | 'keep';

export const FONT_SIZES = [16, 18, 20] as const;
export const DEFAULT_FONT_SIZE = 18;
const LINE_HEIGHT = 1.6;
/** The quiet editor's top and bottom padding, in pixels. */
export const QUIET_PADDING = 32;

export type LayoutGroupId =
  | 'typography'
  | 'quietEditor'
  | 'quietWindow'
  | 'zen'
  | 'autoSave'
  | 'prettier'
  | 'typewriterWithZen'
  | 'zenOnOpen';

export interface LayoutGroup {
  id: LayoutGroupId;
  label: string;
  detail: string;
  /** Picked when the list opens. */
  preselected: boolean;
  /** Settings VS Code applies only with the folder open on its own. */
  window: boolean;
}

export const LAYOUT_GROUPS: readonly LayoutGroup[] = [
  {
    id: 'typography',
    label: 'Typography',
    detail:
      'Wrap at the project width; no line numbers, line highlight or suggestions',
    preselected: true,
    window: false,
  },
  {
    id: 'quietEditor',
    label: 'Quiet editor',
    detail:
      'No minimap, sticky scroll, lightbulb or highlights; room above and below the text',
    preselected: true,
    window: false,
  },
  {
    id: 'quietWindow',
    label: 'Quiet window',
    detail: 'No command center, layout controls or breadcrumbs; a short title',
    preselected: true,
    window: true,
  },
  {
    id: 'zen',
    label: 'Zen mode',
    detail: 'Centred, without tabs, status bar or activity bar',
    preselected: true,
    window: true,
  },
  {
    id: 'autoSave',
    label: 'Save when you leave the editor',
    detail: 'Scribbles save when the editor loses focus',
    preselected: true,
    window: false,
  },
  {
    id: 'prettier',
    label: 'Format on save with Prettier',
    detail: 'Wraps scribbles at the project width when you save',
    preselected: true,
    window: false,
  },
  {
    id: 'typewriterWithZen',
    label: 'Typewriter scrolling in Zen mode',
    detail: 'The line you type on stays in the middle while in Zen mode',
    preselected: true,
    window: false,
  },
  {
    id: 'zenOnOpen',
    label: 'Start in Zen mode',
    detail: 'Enter Zen mode when the project opens',
    preselected: false,
    window: false,
  },
];

const PRETTIER = 'esbenp.prettier-vscode';

/** The settings of a layout group; `typography` depends on the width. */
export function groupSettings(
  id: LayoutGroupId,
  context: { wrap: number; serif: boolean },
): SetupSetting[] {
  const md = (key: string, value: unknown): SetupSetting => ({
    key,
    value,
    scope: 'markdown',
  });
  const window = (key: string, value: unknown): SetupSetting => ({
    key,
    value,
    scope: 'window',
  });
  const resource = (key: string, value: unknown): SetupSetting => ({
    key,
    value,
    scope: 'resource',
  });
  switch (id) {
    case 'typography':
      return [
        md('editor.wordWrap', 'wordWrapColumn'),
        md('editor.wordWrapColumn', wrapColumn(context.wrap, context.serif)),
        md('editor.lineNumbers', 'off'),
        md('editor.renderLineHighlight', 'none'),
        md('editor.guides.indentation', false),
        md('editor.quickSuggestions', {
          other: 'off',
          comments: 'off',
          strings: 'off',
        }),
        md('editor.wordBasedSuggestions', 'off'),
      ];
    case 'quietEditor':
      return [
        md('editor.minimap.enabled', false),
        md('editor.stickyScroll.enabled', false),
        md('editor.glyphMargin', false),
        md('editor.lightbulb.enabled', 'off'),
        md('editor.occurrencesHighlight', 'off'),
        md('editor.selectionHighlight', false),
        md('editor.matchBrackets', 'never'),
        md('editor.unicodeHighlight.ambiguousCharacters', false),
        md('editor.overviewRulerBorder', false),
        md('editor.hideCursorInOverviewRuler', true),
        md('editor.showFoldingControls', 'mouseover'),
        md('editor.cursorBlinking', 'phase'),
        md('editor.cursorSmoothCaretAnimation', 'on'),
        md('editor.cursorWidth', 2),
        md('editor.smoothScrolling', true),
        md('editor.scrollbar.verticalScrollbarSize', 10),
        md('editor.padding.top', QUIET_PADDING),
        md('editor.padding.bottom', QUIET_PADDING),
      ];
    case 'quietWindow':
      return [
        window('window.commandCenter', false),
        window('workbench.layoutControl.enabled', false),
        window('breadcrumbs.enabled', false),
        window(
          'window.title',
          '${dirty}${activeEditorShort}${separator}${rootName}',
        ),
        window('workbench.list.smoothScrolling', true),
        window('scm.diffDecorations', 'none'),
        window('workbench.tips.enabled', false),
        window('workbench.startupEditor', 'none'),
      ];
    case 'zen':
      return [
        window('zenMode.fullScreen', false),
        window('zenMode.centerLayout', true),
        window('zenMode.showTabs', 'none'),
        window('zenMode.hideStatusBar', true),
        window('zenMode.hideActivityBar', true),
        window('zenMode.hideLineNumbers', true),
        window('zenMode.silentNotifications', true),
      ];
    case 'autoSave':
      return [md('files.autoSave', 'onFocusChange')];
    case 'prettier':
      return [
        md('editor.formatOnSave', true),
        md('editor.defaultFormatter', PRETTIER),
      ];
    case 'typewriterWithZen':
      return [resource('scribbler.typewriter.default', 'withZen')];
    case 'zenOnOpen':
      return [resource('scribbler.zen.onOpen', true)];
  }
}

export type ThemeId = 'paper' | 'soft' | 'carbon' | 'keep';

export interface ThemeChoice {
  id: ThemeId;
  label: string;
  description?: string;
}

const THEMES = {
  paper: 'scribbler-paper',
  soft: 'scribbler-soft',
  carbon: 'scribbler-carbon',
} as const;

/** The extension the themes come from. */
export const THEME_EXTENSION = 'lars-derichter.scribbler-theme';

/**
 * The theme choices. With `window.autoDetectColorScheme` on, VS Code
 * follows the system and ignores `workbench.colorTheme`, so the choices are
 * pairs for day and night.
 */
export function themeChoices(autoDetect: boolean): ThemeChoice[] {
  return autoDetect
    ? [
        { id: 'paper', label: 'Paper by day, Carbon at night' },
        { id: 'soft', label: 'Soft by day, Carbon at night' },
        { id: 'keep', label: 'Keep my theme' },
      ]
    : [
        { id: 'paper', label: 'Scribbler Paper', description: 'Bond paper' },
        { id: 'soft', label: 'Scribbler Soft', description: 'Softer paper' },
        { id: 'carbon', label: 'Scribbler Carbon', description: 'Dark' },
        { id: 'keep', label: 'Keep my theme' },
      ];
}

function themeSettings(theme: ThemeId, autoDetect: boolean): SetupSetting[] {
  if (theme === 'keep') {
    return [];
  }
  const window = (key: string, value: string): SetupSetting => ({
    key,
    value,
    scope: 'window',
  });
  if (!autoDetect) {
    return [window('workbench.colorTheme', THEMES[theme])];
  }
  return [
    window(
      'workbench.preferredLightColorTheme',
      theme === 'paper' ? THEMES.paper : THEMES.soft,
    ),
    window('workbench.preferredDarkColorTheme', THEMES.carbon),
  ];
}

/**
 * The theme choice whose settings `read` gives back, or `keep`: what a
 * second run of the setup preselects, so that running it again keeps the
 * project's theme.
 */
export function themeOf(
  read: (key: string) => unknown,
  autoDetect: boolean,
): ThemeId {
  for (const choice of themeChoices(autoDetect)) {
    const settings = themeSettings(choice.id, autoDetect);
    if (
      settings.length > 0 &&
      settings.every((setting) => read(setting.key) === setting.value)
    ) {
      return choice.id;
    }
  }
  return 'keep';
}

export interface SetupChoices {
  typeface: TypefaceId;
  /** Whether the writer's own font is a serif, for `typeface: 'keep'`. */
  keptSerif: boolean;
  size: number;
  groups: readonly LayoutGroupId[];
  theme: ThemeId;
  autoDetect: boolean;
  /** The project's wrap width. */
  wrap: number;
}

/** Everything the setup writes for `choices`, in a fixed order. */
export function setupSettings(choices: SetupChoices): SetupSetting[] {
  const font = WRITING_FONTS.find((each) => each.id === choices.typeface);
  const serif = font ? font.serif : choices.keptSerif;
  const settings: SetupSetting[] = [];
  if (font) {
    settings.push({
      key: 'editor.fontFamily',
      value: font.stack,
      scope: 'markdown',
    });
  }
  settings.push(
    { key: 'editor.fontSize', value: choices.size, scope: 'markdown' },
    { key: 'editor.lineHeight', value: LINE_HEIGHT, scope: 'markdown' },
    { key: 'editor.fontLigatures', value: true, scope: 'markdown' },
    {
      key: 'markdown.preview.fontSize',
      value: choices.size,
      scope: 'resource',
    },
  );
  for (const group of LAYOUT_GROUPS) {
    if (choices.groups.includes(group.id)) {
      settings.push(...groupSettings(group.id, { wrap: choices.wrap, serif }));
    }
  }
  settings.push(...themeSettings(choices.theme, choices.autoDetect));
  return settings;
}

/**
 * Whether the setup could have written `value` to `key` (with `scope`):
 * Remove Writing Setup deletes a setting only then, so a value the writer
 * chose by hand stays. A wrap column counts for any width.
 */
export function writtenBySetup(
  key: string,
  scope: SettingScope,
  value: unknown,
): boolean {
  if (scope === 'markdown' && key === 'editor.wordWrapColumn') {
    return typeof value === 'number';
  }
  possible ??= new Set(possibleSettings().map(settingId));
  return possible.has(settingId({ key, scope, value }));
}

/** `possibleSettings()` as ids, made on first use. */
let possible: Set<string> | undefined;

function settingId(setting: Pick<SetupSetting, 'key' | 'scope' | 'value'>) {
  return JSON.stringify([setting.key, setting.scope, setting.value]);
}

/** Every setting the setup can write, with every value it can have. */
export function possibleSettings(): SetupSetting[] {
  const all: SetupSetting[] = [];
  const groups = LAYOUT_GROUPS.map((group) => group.id);
  for (const typeface of [
    ...WRITING_FONTS.map((font) => font.id),
    'keep',
  ] as const) {
    for (const size of FONT_SIZES) {
      for (const autoDetect of [false, true]) {
        for (const theme of ['paper', 'soft', 'carbon', 'keep'] as const) {
          all.push(
            ...setupSettings({
              typeface,
              keptSerif: false,
              size,
              groups,
              theme,
              autoDetect,
              wrap: 76,
            }),
          );
        }
      }
    }
  }
  const ids = new Set<string>();
  return all.filter((setting) => {
    const id = settingId(setting);
    const fresh = !ids.has(id);
    ids.add(id);
    return fresh;
  });
}

export interface Recommendation {
  id: string;
  label: string;
  detail: string;
}

/** The extensions the setup recommends; the spelling dictionary comes on top. */
export const SETUP_RECOMMENDATIONS: readonly Recommendation[] = [
  {
    id: 'lars-derichter.scribbler',
    label: 'Scribbler',
    detail: 'So a co-author gets Scribbler too',
  },
  {
    id: THEME_EXTENSION,
    label: 'Scribbler Theme',
    detail: 'Paper, Soft and Carbon',
  },
  {
    id: PRETTIER,
    label: 'Prettier',
    detail: 'Formats and wraps scribbles',
  },
  {
    id: 'davidanson.vscode-markdownlint',
    label: 'markdownlint',
    detail: 'Checks the markdown, tuned for prose',
  },
  {
    id: 'yzhang.markdown-all-in-one',
    label: 'Markdown All in One',
    detail: 'Shortcuts for bold, italics and lists',
  },
  {
    id: 'streetsidesoftware.code-spell-checker',
    label: 'Code Spell Checker',
    detail: 'Spelling, in the language of the project',
  },
];

/**
 * Whether the setup offers to install Scribbler Theme after it is done: when
 * a Scribbler theme is picked, the theme is not installed, and it was not
 * among the recommendations the setup asked to install.
 */
export function offersTheme(
  theme: ThemeId,
  themeInstalled: boolean,
  recommended: readonly string[],
): boolean {
  return (
    theme !== 'keep' &&
    !themeInstalled &&
    !recommended.some((id) => id.toLowerCase() === THEME_EXTENSION)
  );
}

/** The markdownlint extension, which reads `.markdownlint.jsonc`. */
export const MARKDOWNLINT_EXTENSION = 'davidanson.vscode-markdownlint';
