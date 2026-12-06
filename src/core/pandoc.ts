/**
 * The optional pandoc step of an export preset: whether it may run, what it
 * writes, and its command line for the log.
 */
import type { ExportPreset } from './manifest/types';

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
  let output: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (arg === '-o' || arg === '--output') {
      output = args[i + 1];
      i++;
    } else if (arg.startsWith('--output=')) {
      output = arg.slice('--output='.length);
    } else if (arg.startsWith('-o') && !arg.startsWith('--')) {
      output = arg.slice(2);
    }
  }
  return output === '' || output === '-' ? undefined : output;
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
