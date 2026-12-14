import { describe, expect, it } from 'vitest';
import {
  LAYOUT_GROUPS,
  offersTheme,
  possibleSettings,
  type SetupChoices,
  setupSettings,
  themeChoices,
  themeOf,
  writtenBySetup,
} from './writingSetup';

const ALL_GROUPS = LAYOUT_GROUPS.map((group) => group.id);

function choices(overrides: Partial<SetupChoices> = {}): SetupChoices {
  return {
    typeface: 'typewriter',
    keptSerif: false,
    size: 18,
    groups: ALL_GROUPS,
    theme: 'soft',
    autoDetect: false,
    wrap: 76,
    ...overrides,
  };
}

function value(settings: ReturnType<typeof setupSettings>, key: string) {
  return settings.find((setting) => setting.key === key)?.value;
}

describe('setupSettings', () => {
  it('writes the typeface, size and line height for scribbles', () => {
    const settings = setupSettings(choices());
    expect(settings.slice(0, 5)).toEqual([
      {
        key: 'editor.fontFamily',
        value: "'Courier Prime', 'Courier New', monospace",
        scope: 'markdown',
      },
      { key: 'editor.fontSize', value: 18, scope: 'markdown' },
      { key: 'editor.lineHeight', value: 1.6, scope: 'markdown' },
      { key: 'editor.fontLigatures', value: true, scope: 'markdown' },
      { key: 'markdown.preview.fontSize', value: 18, scope: 'resource' },
    ]);
  });

  it('keeps the writer font, and wraps a serif wider', () => {
    expect(
      value(setupSettings(choices({ typeface: 'keep' })), 'editor.fontFamily'),
    ).toBeUndefined();
    expect(
      value(setupSettings(choices({ wrap: 70 })), 'editor.wordWrapColumn'),
    ).toBe(70);
    expect(
      value(
        setupSettings(choices({ typeface: 'serif' })),
        'editor.wordWrapColumn',
      ),
    ).toBe(84);
    expect(
      value(
        setupSettings(choices({ typeface: 'keep', keptSerif: true })),
        'editor.wordWrapColumn',
      ),
    ).toBe(84);
  });

  it('writes only the groups picked', () => {
    const settings = setupSettings(choices({ groups: ['autoSave'] }));
    expect(value(settings, 'files.autoSave')).toBe('onFocusChange');
    expect(value(settings, 'editor.minimap.enabled')).toBeUndefined();
    expect(value(settings, 'zenMode.centerLayout')).toBeUndefined();
  });

  it('puts editor settings in [markdown] and the layout in window settings', () => {
    const settings = setupSettings(choices());
    for (const setting of settings) {
      if (
        setting.key.startsWith('editor.') ||
        setting.key === 'files.autoSave'
      ) {
        expect(setting.scope, setting.key).toBe('markdown');
      }
      if (/^(zenMode|window|workbench)\./.test(setting.key)) {
        expect(setting.scope, setting.key).toBe('window');
      }
    }
    expect(
      settings.filter((setting) => setting.scope === 'window').length,
    ).toBe(16);
  });

  it('sets the focus defaults from Part B', () => {
    const settings = setupSettings(choices());
    expect(value(settings, 'scribbler.typewriter.default')).toBe('withZen');
    expect(value(settings, 'scribbler.zen.onOpen')).toBe(true);
    expect(
      LAYOUT_GROUPS.find((group) => group.id === 'zenOnOpen')?.preselected,
    ).toBe(false);
  });

  it('writes one theme, or a day and night pair when VS Code follows the system', () => {
    expect(value(setupSettings(choices()), 'workbench.colorTheme')).toBe(
      'scribbler-soft',
    );
    const paired = setupSettings(choices({ theme: 'paper', autoDetect: true }));
    expect(value(paired, 'workbench.colorTheme')).toBeUndefined();
    expect(value(paired, 'workbench.preferredLightColorTheme')).toBe(
      'scribbler-paper',
    );
    expect(value(paired, 'workbench.preferredDarkColorTheme')).toBe(
      'scribbler-carbon',
    );
    expect(
      setupSettings(choices({ theme: 'keep' })).some((setting) =>
        setting.key.includes('ColorTheme'),
      ),
    ).toBe(false);
  });
});

describe('themeChoices', () => {
  it('offers pairs when VS Code follows the system', () => {
    expect(themeChoices(false).map((choice) => choice.id)).toEqual([
      'paper',
      'soft',
      'carbon',
      'keep',
    ]);
    expect(themeChoices(true).map((choice) => choice.id)).toEqual([
      'paper',
      'soft',
      'keep',
    ]);
  });
});

describe('writtenBySetup', () => {
  it('knows every value the setup can write', () => {
    for (const setting of possibleSettings()) {
      expect(writtenBySetup(setting.key, setting.scope, setting.value)).toBe(
        true,
      );
    }
  });

  it('leaves values the writer chose by hand', () => {
    expect(writtenBySetup('editor.fontSize', 'markdown', 17)).toBe(false);
    expect(writtenBySetup('editor.fontFamily', 'markdown', 'Menlo')).toBe(
      false,
    );
    expect(writtenBySetup('editor.fontSize', 'resource', 18)).toBe(false);
    expect(writtenBySetup('workbench.colorTheme', 'window', 'Monokai')).toBe(
      false,
    );
  });

  it('counts any wrap column, since the width changes', () => {
    expect(writtenBySetup('editor.wordWrapColumn', 'markdown', 66)).toBe(true);
    expect(writtenBySetup('editor.wordWrapColumn', 'markdown', 'x')).toBe(
      false,
    );
  });
});

describe('themeOf', () => {
  it('finds the theme the settings name', () => {
    const values: Record<string, unknown> = {
      'workbench.colorTheme': 'scribbler-carbon',
    };
    expect(themeOf((key) => values[key], false)).toBe('carbon');
  });

  it('finds a day and night pair', () => {
    const values: Record<string, unknown> = {
      'workbench.preferredLightColorTheme': 'scribbler-soft',
      'workbench.preferredDarkColorTheme': 'scribbler-carbon',
    };
    expect(themeOf((key) => values[key], true)).toBe('soft');
  });

  it('keeps a theme the setup did not write', () => {
    const values: Record<string, unknown> = {
      'workbench.colorTheme': 'Monokai',
    };
    expect(themeOf((key) => values[key], false)).toBe('keep');
    expect(themeOf(() => undefined, true)).toBe('keep');
  });
});

describe('offersTheme', () => {
  const theme = 'lars-derichter.scribbler-theme';

  it('offers a picked Scribbler theme that is not installed', () => {
    expect(offersTheme('paper', false, ['esbenp.prettier-vscode'])).toBe(true);
  });

  it('does not offer it when the setup asked to install it', () => {
    expect(offersTheme('paper', false, [theme])).toBe(false);
    expect(offersTheme('soft', false, ['Lars-Derichter.Scribbler-Theme'])).toBe(
      false,
    );
  });

  it('does not offer it when installed or when the theme is kept', () => {
    expect(offersTheme('carbon', true, [])).toBe(false);
    expect(offersTheme('keep', false, [])).toBe(false);
  });
});
