import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  type ExportRecord,
  isRecordName,
  newerName,
  parseRecord,
  type RecordEntry,
  recordFileName,
  RECORDS_FOLDER,
  recordStem,
  recordsToRemove,
} from '../../core/exportRecord';
import { assertRecordWritable, listFiles } from '../fsUtil';
import type { Project } from '../project/project';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

/** The records folder of a project. */
export function recordsFolder(project: Project): vscode.Uri {
  return vscode.Uri.joinPath(project.folder.uri, ...RECORDS_FOLDER.split('/'));
}

/**
 * Writes `record` as a new file in the project's records folder (a number
 * added to its name when one of the same name exists), then deletes the
 * oldest records of the same Word document beyond the ten newest. Returns
 * the new file. Throws when the record can't be written; a record that
 * can't be deleted is left.
 */
export async function writeRecord(
  project: Project,
  record: ExportRecord,
): Promise<vscode.Uri> {
  const root = project.folder.uri;
  const folder = recordsFolder(project);
  const text = `${JSON.stringify(record)}\n`;
  let written: vscode.Uri | undefined;
  for (let n = 1; n < 100 && !written; n++) {
    const uri = vscode.Uri.joinPath(
      folder,
      recordFileName(record.time, record.docx, n),
    );
    await assertRecordWritable(uri, root);
    if (uri.scheme === 'file') {
      await fs.mkdir(path.dirname(uri.fsPath), { recursive: true });
      try {
        await fs.writeFile(uri.fsPath, encoder.encode(text), { flag: 'wx' });
        written = uri;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
          throw error;
        }
      }
    } else if (!(await statOf(uri))) {
      await vscode.workspace.fs.writeFile(uri, encoder.encode(text));
      written = uri;
    }
  }
  if (!written) {
    throw new Error('too many records of this second');
  }
  await pruneRecords(project, record.docx);
  return written;
}

/** Writes `record` over the file of `stored`, as it was read. */
export async function rewriteRecord(
  project: Project,
  stored: StoredRecord,
  record: ExportRecord,
): Promise<void> {
  await assertRecordWritable(stored.uri, project.folder.uri);
  await vscode.workspace.fs.writeFile(
    stored.uri,
    encoder.encode(`${JSON.stringify(record)}\n`),
  );
}

async function statOf(uri: vscode.Uri): Promise<vscode.FileStat | undefined> {
  return vscode.workspace.fs.stat(uri).then(
    (stat) => stat,
    () => undefined,
  );
}

/** Deletes the records of `docx` beyond the ten newest. */
async function pruneRecords(project: Project, docx: string): Promise<void> {
  const folder = recordsFolder(project);
  const stem = recordStem(docx);
  const names = (await listFiles(folder)).filter(
    (name) => isRecordName(name) && name.includes(`Z-${stem}`),
  );
  const entries: RecordEntry[] = [];
  for (const name of names) {
    const { record } = await readRecordFile(vscode.Uri.joinPath(folder, name));
    if (record) {
      entries.push({ name, docx: record.docx, time: record.time });
    }
  }
  for (const name of recordsToRemove(entries, docx)) {
    const uri = vscode.Uri.joinPath(folder, name);
    try {
      await assertRecordWritable(uri, project.folder.uri);
      await vscode.workspace.fs.delete(uri);
    } catch {
      // Left for the next export to try again.
    }
  }
}

/** A record file read: the record, or whether a newer Scribbler wrote it. */
async function readRecordFile(
  uri: vscode.Uri,
): Promise<{ record?: ExportRecord; newer?: boolean }> {
  try {
    const parsed = parseRecord(
      decoder.decode(await vscode.workspace.fs.readFile(uri)),
    );
    return parsed.ok ? { record: parsed.record } : { newer: !!parsed.newer };
  } catch {
    return {};
  }
}

/** A record on disk, read. */
export interface StoredRecord {
  uri: vscode.Uri;
  name: string;
  record: ExportRecord;
}

/**
 * Every record of the project that this version of Scribbler can read,
 * newest first, and how many records a newer version wrote. Files in the
 * folder that are not records are skipped.
 */
export async function readRecords(
  project: Project,
): Promise<{ records: StoredRecord[]; newer: number }> {
  const folder = recordsFolder(project);
  const records: StoredRecord[] = [];
  let newer = 0;
  for (const name of await listFiles(folder)) {
    if (!isRecordName(name)) {
      continue;
    }
    const uri = vscode.Uri.joinPath(folder, name);
    const read = await readRecordFile(uri);
    if (read.record) {
      records.push({ uri, name, record: read.record });
    } else if (read.newer) {
      newer++;
    }
  }
  records.sort(
    (a, b) =>
      b.record.time.localeCompare(a.record.time) || newerName(a.name, b.name),
  );
  return { records, newer };
}
