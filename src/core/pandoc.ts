/**
 * The optional pandoc step of an export preset: whether it may run, what it
 * writes, and its command line for the log.
 */
import { parseDocument } from 'yaml';
import { inExports, normalizeOutput, outputProblem } from './exportPaths';
import type { ExportPreset, Manifest } from './manifest/types';
import { displaySafe } from './util';
import { convertYaml } from './yamlText';

/**
 * Why Scribbler won't run `executable` as pandoc on `platform`, or
 * undefined. On Windows a .cmd or .bat file runs only through cmd.exe,
 * which parses the arguments again by rules of its own; Scribbler starts
 * pandoc without a shell, so its arguments are never parsed or expanded.
 * Windows ignores dots and spaces at the end of a file name, so they don't
 * hide the extension.
 */
export function pandocExecutableProblem(
  executable: string,
  platform: string,
): string | undefined {
  const name = executable.trim().replace(/[. ]+$/, '');
  if (platform !== 'win32' || !/\.(?:cmd|bat)$/i.test(name)) {
    return undefined;
  }
  const file = name.split(/[\\/]/).pop() ?? name;
  return `scribbler.pandoc.path points to ${displaySafe(file)}. ${NO_SCRIPTS}`;
}

/**
 * Why Scribbler won't run `file`, the only pandoc found on `PATH`: a `.cmd`
 * or `.bat` (Windows), as a package manager installs.
 */
export function pandocScriptProblem(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? file;
  return `The pandoc on your PATH is ${displaySafe(name)}. ${NO_SCRIPTS}`;
}

const NO_SCRIPTS =
  "Scribbler doesn't run pandoc through a .cmd or .bat file: the command prompt would read pandoc's arguments again. Set scribbler.pandoc.path to pandoc.exe itself.";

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

/** How a pandoc option takes its value. */
type Arity = 'none' | 'required' | 'optional';

/**
 * Pandoc's long options (pandoc 3.14, `pandoc --help`), aliases of one
 * option under one name. Pandoc parses its arguments with GNU-style getopt:
 * a long option may be abbreviated to any prefix that names one option, a
 * required value follows `=` or comes as the next argument, an optional
 * value only after `=`.
 */
const LONG_OPTIONS: Record<string, Arity> = {
  abbreviations: 'required',
  ascii: 'optional',
  'base-header-level': 'required',
  'bash-completion': 'none',
  biblatex: 'none',
  bibliography: 'required',
  'chunk-template': 'required',
  'citation-abbreviations': 'required',
  citeproc: 'none',
  columns: 'required',
  completion: 'required',
  csl: 'required',
  css: 'required',
  'data-dir': 'required',
  'default-image-extension': 'required',
  defaults: 'required',
  dpi: 'required',
  'dump-args': 'optional',
  'email-obfuscation': 'required',
  'embed-resources': 'optional',
  eol: 'required',
  'epub-chapter-level': 'required',
  'epub-cover-image': 'required',
  'epub-embed-font': 'required',
  'epub-metadata': 'required',
  'epub-subdirectory': 'required',
  'epub-title-page': 'optional',
  'extract-media': 'required',
  'fail-if-warnings': 'optional',
  'figure-caption-position': 'required',
  'file-scope': 'optional',
  filter: 'required',
  from: 'required',
  gladtex: 'none',
  help: 'none',
  'highlight-style': 'required',
  'html-q-tags': 'optional',
  'id-prefix': 'required',
  'ignore-args': 'optional',
  'include-after-body': 'required',
  'include-before-body': 'required',
  'include-in-header': 'required',
  incremental: 'optional',
  'indented-code-classes': 'required',
  'ipynb-output': 'required',
  katex: 'optional',
  'link-images': 'optional',
  'list-extensions': 'optional',
  'list-highlight-languages': 'none',
  'list-highlight-styles': 'none',
  'list-input-formats': 'none',
  'list-of-figures': 'optional',
  'list-of-tables': 'optional',
  'list-output-formats': 'none',
  'list-tables': 'optional',
  listings: 'optional',
  log: 'required',
  'lua-filter': 'required',
  'markdown-headings': 'required',
  'math-method': 'required',
  mathjax: 'optional',
  mathml: 'none',
  metadata: 'required',
  'metadata-file': 'required',
  natbib: 'none',
  'no-check-certificate': 'optional',
  'no-highlight': 'none',
  'number-offset': 'required',
  'number-sections': 'optional',
  output: 'required',
  'pdf-engine': 'required',
  'pdf-engine-opt': 'required',
  'preserve-tabs': 'optional',
  'print-default-data-file': 'required',
  'print-default-template': 'required',
  'print-highlight-style': 'required',
  quiet: 'none',
  'reference-doc': 'required',
  'reference-links': 'optional',
  'reference-location': 'required',
  'request-header': 'required',
  'resource-path': 'required',
  sandbox: 'optional',
  'section-divs': 'optional',
  'self-contained': 'optional',
  'shift-heading-level-by': 'required',
  'slide-level': 'required',
  'split-level': 'required',
  standalone: 'optional',
  'strip-comments': 'optional',
  'syntax-definition': 'required',
  'syntax-highlighting': 'required',
  'tab-stop': 'required',
  'table-caption-position': 'required',
  template: 'required',
  'title-prefix': 'required',
  to: 'required',
  toc: 'optional',
  'toc-depth': 'required',
  'top-level-division': 'required',
  trace: 'optional',
  'track-changes': 'required',
  'typst-input': 'required',
  variable: 'required',
  'variable-json': 'required',
  verbose: 'none',
  version: 'none',
  webtex: 'optional',
  wrap: 'required',
};

/** Other names of the same options. */
const LONG_ALIASES: Record<string, string> = {
  read: 'from',
  write: 'to',
  'table-of-contents': 'toc',
  lof: 'list-of-figures',
  lot: 'list-of-tables',
};

/** Pandoc's short options and the long option each stands for. */
const SHORT_OPTIONS: Record<string, string> = {
  f: 'from',
  r: 'from',
  t: 'to',
  w: 'to',
  o: 'output',
  M: 'metadata',
  d: 'defaults',
  s: 'standalone',
  V: 'variable',
  N: 'number-sections',
  H: 'include-in-header',
  B: 'include-before-body',
  A: 'include-after-body',
  p: 'preserve-tabs',
  F: 'filter',
  L: 'lua-filter',
  i: 'incremental',
  T: 'title-prefix',
  c: 'css',
  C: 'citeproc',
  D: 'print-default-template',
  v: 'version',
  h: 'help',
};

/** What a write of pandoc's is for, and how the messages name it. */
export type PandocWriteKind = 'output' | 'log' | 'extract-media';

/** A file or folder pandoc writes, as an option or defaults file names it. */
export interface PandocWrite {
  kind: PandocWriteKind;
  /** The path as written, relative to the project folder. */
  path: string;
  /** Where it was named: `-o`, `--log`, `defaults file d.yaml`. */
  source: string;
}

/** A pandoc argument that writes, or that reads more options from a file. */
export type PandocArg = PandocWrite | { kind: 'defaults'; path: string };

/** The long option `-o`, `--log` and `--extract-media` stand for. */
const WRITES: Record<string, PandocWriteKind> = {
  output: 'output',
  log: 'log',
  'extract-media': 'extract-media',
};

/**
 * The long option `name` stands for, exactly or as an abbreviation that
 * names one option; undefined when it names none or several (pandoc then
 * stops with an error before it writes anything).
 */
function longOption(name: string): string | undefined {
  if (name in LONG_OPTIONS) {
    return name;
  }
  if (name in LONG_ALIASES) {
    return LONG_ALIASES[name];
  }
  const matches = new Set(
    [...Object.keys(LONG_OPTIONS), ...Object.keys(LONG_ALIASES)]
      .filter((candidate) => candidate.startsWith(name))
      .map((candidate) => LONG_ALIASES[candidate] ?? candidate),
  );
  return matches.size === 1 ? [...matches][0] : undefined;
}

/**
 * The arguments that make pandoc write a file (`-o`, `--log`,
 * `--extract-media`, in every spelling pandoc accepts: `-o F`, `-oF`,
 * bundled as in `-so F`, `--output F`, `--output=F`, abbreviated as in
 * `--out=F`) or read options from a defaults file (`-d F`, `--defaults=F`),
 * in order. Parsed the way pandoc's getopt does; `--` ends the options. An
 * output of `-` (standard output) is left out. Where pandoc's parse is
 * ambiguous (an optional value glued to a short option, `-sNo F`), both
 * readings are taken, so nothing pandoc might write is missed.
 */
export function pandocArgWrites(args: readonly string[]): PandocArg[] {
  const found: PandocArg[] = [];
  const take = (option: string, value: string | undefined, as: string) => {
    if (value === undefined || value === '') {
      return;
    }
    if (option === 'defaults') {
      found.push({ kind: 'defaults', path: value });
      return;
    }
    const kind = WRITES[option];
    if (kind && !(kind === 'output' && value === '-')) {
      found.push({ kind, path: value, source: as });
    }
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (arg === '--') {
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = arg.slice(2, eq < 0 ? undefined : eq);
      const option = longOption(name);
      if (option === undefined) {
        continue;
      }
      const arity = LONG_OPTIONS[option];
      if (eq >= 0) {
        take(option, arg.slice(eq + 1), `--${option}`);
      } else if (arity === 'required') {
        take(option, args[i + 1], `--${option}`);
        i++;
      }
      continue;
    }
    if (!arg.startsWith('-') || arg === '-') {
      continue;
    }
    // A cluster of short options: `-so F`, `-oF`.
    for (let at = 1; at < arg.length; at++) {
      const option = SHORT_OPTIONS[arg[at] ?? ''];
      if (option === undefined) {
        continue;
      }
      const rest = arg.slice(at + 1);
      const arity = LONG_OPTIONS[option];
      if (arity === 'required') {
        if (rest === '') {
          take(option, args[i + 1], `-${arg[at]}`);
          i++;
        } else {
          take(option, rest, `-${arg[at]}`);
        }
        break;
      }
      if (arity === 'optional' && /^(?:true|false)$/.test(rest)) {
        break;
      }
    }
  }
  return found;
}

/**
 * The file pandoc writes, from the last `-o`/`--output` in any spelling
 * (see `pandocArgWrites`). Undefined when the arguments name none (pandoc
 * then writes to standard output) or name `-`.
 */
export function pandocOutput(args: readonly string[]): string | undefined {
  return pandocOutputs(args).at(-1);
}

/** Whether the file pandoc writes (`pandocOutput`) is a Word document. */
export function writesDocx(args: readonly string[]): boolean {
  return /\.docx$/i.test(pandocOutput(args) ?? '');
}

/**
 * Every file the arguments tell pandoc to write with `-o`/`--output`, in
 * order; `-` (standard output) is left out.
 */
export function pandocOutputs(args: readonly string[]): string[] {
  return pandocArgWrites(args).flatMap((arg) =>
    arg.kind === 'output' ? [arg.path] : [],
  );
}

/** The keys of a pandoc defaults file that write, by kind. */
const DEFAULTS_KEYS: Record<string, PandocWriteKind> = {
  'output-file': 'output',
  'log-file': 'log',
  'extract-media': 'extract-media',
};

/**
 * What a pandoc defaults file makes pandoc write (`output-file`,
 * `log-file`, `extract-media`) and the defaults files it pulls in
 * (`defaults`), in the order of its keys. `file` is the defaults file as
 * named, relative to the project folder: `${.}` in a path stands for its
 * folder. A value Scribbler can't check (not text, another `${…}`
 * variable) is an error, and so is YAML that is not a map. The errors
 * complete "Scribbler can't use the defaults file <file>: …".
 */
export function defaultsFileWrites(
  text: string,
  file: string,
): { ok: true; args: PandocArg[] } | { ok: false; error: string } {
  const document = parseDocument(text);
  if (document.errors.length > 0) {
    return {
      ok: false,
      error: `it is not valid YAML (${(document.errors[0]?.message ?? '').split('\n')[0]})`,
    };
  }
  const converted = convertYaml(document);
  if (!converted.ok) {
    return { ok: false, error: `it can't be read: ${converted.message}` };
  }
  const data = converted.value;
  if (data === null || data === undefined) {
    return { ok: true, args: [] };
  }
  if (typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'it is not a map of options' };
  }
  const slash = file.replace(/\\/g, '/').lastIndexOf('/');
  const folder = slash < 0 ? '.' : file.slice(0, slash) || '/';
  const expand = (key: string, value: unknown): string | { error: string } => {
    if (typeof value !== 'string') {
      return { error: `its ${key} is not text` };
    }
    const expanded = value.replace(/\$\{\.\}/g, folder);
    if (expanded.includes('${')) {
      return {
        error: `its ${key} uses a variable Scribbler can't check (${value})`,
      };
    }
    return expanded;
  };
  const args: PandocArg[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined) {
      continue;
    }
    if (key === 'defaults') {
      for (const item of Array.isArray(value) ? value : [value]) {
        const path = expand(key, item);
        if (typeof path !== 'string') {
          return { ok: false, error: path.error };
        }
        args.push({ kind: 'defaults', path });
      }
      continue;
    }
    const kind = DEFAULTS_KEYS[key];
    if (kind === undefined) {
      continue;
    }
    const path = expand(key, value);
    if (typeof path !== 'string') {
      return { ok: false, error: path.error };
    }
    if (path !== '' && !(kind === 'output' && path === '-')) {
      args.push({ kind, path, source: `defaults file ${file}` });
    }
  }
  return { ok: true, args };
}

/** How messages name a write: "Pandoc's output exports/a.docx". */
export function describeWrite(write: PandocWrite): string {
  const what =
    write.kind === 'output'
      ? "Pandoc's output"
      : write.kind === 'log'
        ? "Pandoc's log file"
        : "Pandoc's media folder";
  return `${what} ${write.path} (${write.source})`;
}

/**
 * Why pandoc may not write `writes`, or undefined when it may: the same
 * rules as an export preset's output, except that any file type is fine.
 * Inside the project folder, no segment starting with a dot, not over the
 * manifest or a scribble, not into a section folder. The output itself goes
 * into the exports folder; a log or extracted media may go elsewhere.
 */
export function pandocWriteProblem(
  writes: readonly PandocWrite[],
  manifest: Pick<Manifest, 'sections'>,
): string | undefined {
  for (const write of writes) {
    const name = describeWrite(write);
    const normalized = normalizeOutput(write.path);
    if (normalized === undefined) {
      return `${name} must be a path inside the project folder, such as exports/book.docx.`;
    }
    if (normalized.split('/').some((segment) => segment.startsWith('.'))) {
      return `${name} can't be in a folder or file whose name starts with a dot: those hold settings, not exports.`;
    }
    const problem = outputProblem(normalized, manifest);
    if (problem) {
      return `${name}: ${problem}`;
    }
    if (write.kind === 'output' && !inExports(normalized)) {
      return `${name} must be in exports/, where every export goes, such as exports/book.docx.`;
    }
  }
  return undefined;
}

/**
 * Why pandoc may not write the files its arguments name, or undefined when
 * it may (see `pandocWriteProblem`). Defaults files are not read here.
 */
export function pandocOutputProblem(
  args: readonly string[],
  manifest: Pick<Manifest, 'sections'>,
): string | undefined {
  return pandocWriteProblem(
    pandocArgWrites(args).filter(
      (arg): arg is PandocWrite => arg.kind !== 'defaults',
    ),
    manifest,
  );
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
