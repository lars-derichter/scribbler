/**
 * The optional pandoc step of an export preset: whether it may run, what it
 * writes, and its command line for the log.
 */
import { normalizeOutput, outputProblem } from './exportPaths';
import type { ExportPreset, Manifest } from './manifest/types';

export type PandocStep =
  | { kind: 'none' }
  | { kind: 'run'; args: string[] }
  /** The preset has a pandoc step, but the workspace is not trusted. */
  | { kind: 'untrusted' };

/**
 * Whether the preset's pandoc step runs. Pandoc runs with any arguments a
 * preset gives it, and filters can execute code, so a project's preset is
 * like its build script: it runs only in a trusted workspace.
 */
export function pandocStep(
  preset: Pick<ExportPreset, 'pandoc'> | undefined,
  trusted: boolean,
): PandocStep {
  if (!preset?.pandoc) {
    return { kind: 'none' };
  }
  return trusted
    ? { kind: 'run', args: [...preset.pandoc.args] }
    : { kind: 'untrusted' };
}

/**
 * The file pandoc writes, from `-o FILE`, `-oFILE`, `--output FILE` or
 * `--output=FILE` (the last one counts). Undefined when the arguments
 * name none (pandoc then writes to standard output) or name `-`.
 */
export function pandocOutput(args: readonly string[]): string | undefined {
  return pandocOutputs(args).at(-1);
}

/**
 * Every file the arguments tell pandoc to write with `-o`/`--output`, in
 * order; `-` (standard output) is left out.
 */
export function pandocOutputs(args: readonly string[]): string[] {
  const outputs: (string | undefined)[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (arg === '-o' || arg === '--output') {
      outputs.push(args[i + 1]);
      i++;
    } else if (arg.startsWith('--output=')) {
      outputs.push(arg.slice('--output='.length));
    } else if (arg.startsWith('-o') && !arg.startsWith('--')) {
      outputs.push(arg.slice(2));
    }
  }
  return outputs.filter(
    (output): output is string =>
      output !== undefined && output !== '' && output !== '-',
  );
}

/**
 * Why pandoc may not write the files its arguments name, or undefined when
 * it may: the same rules as an export preset's output, except that any
 * file type is fine. Inside the project folder, no segment starting with a
 * dot, not over the manifest or a scribble, not into a section folder.
 */
export function pandocOutputProblem(
  args: readonly string[],
  manifest: Pick<Manifest, 'sections'>,
): string | undefined {
  for (const output of pandocOutputs(args)) {
    const normalized = normalizeOutput(output);
    if (normalized === undefined) {
      return `Pandoc's output ${output} must be a path inside the project folder, such as build/book.docx.`;
    }
    if (normalized.split('/').some((segment) => segment.startsWith('.'))) {
      return `Pandoc's output ${output} can't be in a folder or file whose name starts with a dot: those hold settings, not exports.`;
    }
    const problem = outputProblem(normalized, manifest);
    if (problem) {
      return `Pandoc's output: ${problem}`;
    }
  }
  return undefined;
}

/**
 * The command as one line, for the log only: arguments with spaces or
 * quotes are quoted POSIX style. Never run this through a shell.
 */
export function commandLine(
  executable: string,
  args: readonly string[],
): string {
  return [executable, ...args].map(quote).join(' ');
}

function quote(arg: string): string {
  if (arg !== '' && /^[\w@%+=:,./-]+$/.test(arg)) {
    return arg;
  }
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/**
 * The arguments pandoc runs with: the exported file (relative to the
 * project folder, given as `./<file>`), then the preset's
 * arguments. Pandoc looks for images relative to its working directory
 * (the project folder), while the export's links are relative to the
 * exported file, so the file's folder goes first on the resource path,
 * unless the preset sets its own. `delimiter` is the platform's path list
 * separator (`:`, or `;` on Windows).
 */
export function pandocArgs(
  input: string,
  args: readonly string[],
  delimiter: string,
): string[] {
  const folder = input.includes('/')
    ? input.slice(0, input.lastIndexOf('/'))
    : '';
  const own = args.some(
    (arg) => arg === '--resource-path' || arg.startsWith('--resource-path='),
  );
  // `./`, so a file name starting with `-` is not read as an option.
  const file = `./${input}`;
  return folder === '' || own
    ? [file, ...args]
    : [file, `--resource-path=${folder}${delimiter}.`, ...args];
}
