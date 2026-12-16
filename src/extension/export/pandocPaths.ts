import * as path from 'node:path';
import * as vscode from 'vscode';
import { normalizeOutput, outputProblem } from '../../core/exportPaths';
import type { Manifest } from '../../core/manifest';
import {
  defaultsFileWrites,
  describeWrite,
  type PandocArg,
  pandocArgWrites,
  type PandocWrite,
  pandocWriteProblem,
} from '../../core/pandoc';
import { checkWrite } from '../fsUtil';
import { UserError } from '../notify';
import type { Project } from '../project/project';
import { openManifest } from '../project/projectManager';

/** Defaults files pulling in defaults files, deeper than this, are refused. */
const MAX_DEFAULTS_DEPTH = 10;

/**
 * Checks every file and folder a pandoc step writes before it runs: `-o`,
 * `--log` and `--extract-media` in every spelling pandoc accepts, and the
 * `output-file`, `log-file` and `extract-media` of every defaults file
 * (`-d`), read from the project folder. Each must follow the rules of a
 * preset's output (any file type): inside the project folder, no folder or
 * file whose name starts with a dot, not over the manifest or a scribble,
 * not in a section folder; and the same once links are resolved, the final
 * path included, since pandoc writes through a link there. Refuses a
 * defaults file it can't read. Returns the file pandoc's output ends up in,
 * if it names one.
 */
export async function checkPandocWrites(
  project: Project,
  manifest: Manifest,
  args: readonly string[],
  label: string,
): Promise<{ output?: string }> {
  const actions = [
    { title: 'Open scribbler.yaml', run: () => openManifest(project) },
  ];
  const refuse = (message: string) =>
    new UserError(
      `${message.replace(/\.$/, '')} (export preset '${label}').`,
      actions,
    );

  const writes = await expand(project, pandocArgWrites(args), 0, refuse);
  const problem = pandocWriteProblem(writes, manifest);
  if (problem) {
    throw refuse(problem);
  }
  const root = project.folder.uri;
  for (const write of writes) {
    const normalized = normalizeOutput(write.path) ?? write.path;
    const uri = vscode.Uri.joinPath(root, ...normalized.split('/'));
    const checked = await checkWrite(uri, root, 'follow');
    if (!checked.ok) {
      throw refuse(
        `${describeWrite(write)} ${checked.reason.replace(/^it /, '')}. Choose a folder inside the project, such as exports/.`,
      );
    }
    const linked = checked.real === normalized ? undefined : checked.real;
    const linkedProblem = linked && outputProblem(linked, manifest);
    if (linkedProblem) {
      throw refuse(
        `${describeWrite(write)} leads to ${linked} through a link. ${linkedProblem}`,
      );
    }
  }
  return {
    output: writes.filter((write) => write.kind === 'output').at(-1)?.path,
  };
}

/**
 * The writes of `args` with every defaults file read and put in its place,
 * in the order pandoc applies them.
 */
async function expand(
  project: Project,
  args: readonly PandocArg[],
  depth: number,
  refuse: (message: string) => UserError,
): Promise<PandocWrite[]> {
  const writes: PandocWrite[] = [];
  for (const arg of args) {
    if (arg.kind !== 'defaults') {
      writes.push(arg);
      continue;
    }
    if (depth >= MAX_DEFAULTS_DEPTH) {
      throw refuse(
        `Pandoc's defaults files pull in other defaults files more than ${MAX_DEFAULTS_DEPTH} deep, so Scribbler can't check what pandoc writes`,
      );
    }
    // Pandoc reads the file by the name given and, when there is none,
    // with .yaml added; it looks in its working directory (the project
    // folder) first, then in its user data folder, which Scribbler does not
    // read.
    const found = await readDefaults(project, arg.path);
    if (!found) {
      throw refuse(
        `Scribbler can't read the pandoc defaults file ${arg.path} in the project folder, so it can't check what pandoc writes. Keep defaults files in the project folder`,
      );
    }
    const { file, text } = found;
    const read = defaultsFileWrites(text, file);
    if (!read.ok) {
      throw refuse(
        `Scribbler can't use the pandoc defaults file ${file}: ${read.error}`,
      );
    }
    writes.push(...(await expand(project, read.args, depth + 1, refuse)));
  }
  return writes;
}

/** The defaults file pandoc reads for `name`, and its text. */
async function readDefaults(
  project: Project,
  name: string,
): Promise<{ file: string; text: string } | undefined> {
  for (const file of [name, `${name}.yaml`]) {
    const uri = path.isAbsolute(file)
      ? vscode.Uri.file(file)
      : vscode.Uri.joinPath(project.folder.uri, ...file.split(/[\\/]/));
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.type & vscode.FileType.Directory) {
        continue;
      }
      const bytes = await vscode.workspace.fs.readFile(uri);
      return { file, text: new TextDecoder('utf-8').decode(bytes) };
    } catch {
      // Not there: the next name.
    }
  }
  return undefined;
}
