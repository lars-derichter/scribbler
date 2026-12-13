import type { Choice } from '../../core/choices';
import {
  fontOfStack,
  isSerifStack,
  WRITING_FONTS,
  type WritingFont,
  wrapColumn,
} from '../../core/fonts';
import { DEFAULT_WRAP } from '../../core/manifest';
import type { SettingScope } from '../../core/writingSetup';
import { fontInstalled, offerFont } from '../fonts/fontInstaller';
import type { Project } from '../project/project';
import type { Services } from '../services';
import { projectValue, setProjectValue } from '../settings/folderSettings';

const OTHER = 'other';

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
  const folder = project.folder.uri;
  await setProjectValue(folder, 'editor.fontFamily', stack, 'markdown');
  const column = current(project, 'editor.wordWrapColumn', 'markdown');
  if (typeof column === 'number') {
    await setProjectValue(
      folder,
      'editor.wordWrapColumn',
      wrapColumn(project.manifest?.wrap ?? DEFAULT_WRAP, isSerifStack(stack)),
      'markdown',
    );
  }
  if (chosen && !(await fontInstalled(chosen))) {
    await offerFont(services, chosen);
  }
}
