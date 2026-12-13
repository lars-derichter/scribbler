import { describe, expect, it } from 'vitest';
import {
  recordWriteProblem,
  settingsWriteProblem,
  writeProblem,
} from './writePolicy';

describe('writeProblem', () => {
  it('allows ordinary paths', () => {
    expect(writeProblem('draft/a.md', 'draft/a.md', 'replace')).toBeUndefined();
    expect(writeProblem('notes/a.md', 'draft/a.md', 'follow')).toBeUndefined();
    expect(writeProblem('draft', 'draft', 'follow')).toBeUndefined();
    expect(
      writeProblem('scribbler.yaml', 'scribbler.yaml', 'replace'),
    ).toBeUndefined();
  });

  it('refuses a folder on the way whose name starts with a dot', () => {
    expect(writeProblem('notes/config', '.git/config', 'replace')).toBe(
      "it leads into .git/ through a link, and Scribbler doesn't write in a folder whose name starts with a dot",
    );
    expect(writeProblem('a/.b/c/d.md', 'a/.b/c/d.md', 'replace')).toBe(
      "it leads into a/.b/, and Scribbler doesn't write in a folder whose name starts with a dot",
    );
    expect(writeProblem('notes', '.git', 'follow')).toBe(
      "it leads to .git through a link, and Scribbler doesn't write a file or folder whose name starts with a dot",
    );
  });

  it('judges the final name only when the write follows it', () => {
    // Replacing the entry: the declared name is what gets written.
    expect(writeProblem('.gitignore', '.gitignore', 'replace')).toBeUndefined();
    expect(writeProblem('draft/a.md', 'draft/.a.md', 'follow')).toMatch(
      /^it leads to draft\/\.a\.md through a link, /,
    );
  });

  it('refuses a write that reaches the manifest through a link', () => {
    expect(
      writeProblem('notes/scribbler.yaml', 'scribbler.yaml', 'replace'),
    ).toBe('it leads to scribbler.yaml through a link');
    expect(writeProblem('draft/a.md', 'Scribbler.yaml', 'follow')).toBe(
      'it leads to scribbler.yaml through a link',
    );
  });
});

describe('recordWriteProblem', () => {
  it('lets a record be written in .scribbler/exports only', () => {
    expect(
      recordWriteProblem(
        '.scribbler/exports/2026-12-09T14-03-22Z-book.json',
        '.scribbler/exports/2026-12-09T14-03-22Z-book.json',
      ),
    ).toBeUndefined();
    expect(
      recordWriteProblem('.scribbler/exports/a.json', 'elsewhere/a.json'),
    ).toBe('it leads to elsewhere/a.json through a link');
    for (const path of [
      '.scribbler/a.json',
      '.scribbler/exports/a.md',
      '.scribbler/exports/.a.json',
      '.scribbler/exports/sub/a.json',
      '.git/exports/a.json',
    ]) {
      expect(recordWriteProblem(path, path)).toBe(
        'it is not a record in .scribbler/exports',
      );
    }
  });
});

describe('settingsWriteProblem', () => {
  it('lets Scribbler write .vscode/extensions.json only', () => {
    expect(
      settingsWriteProblem(
        '.vscode/extensions.json',
        '.vscode/extensions.json',
      ),
    ).toBeUndefined();
    expect(
      settingsWriteProblem(
        '.vscode/extensions.json',
        'elsewhere/extensions.json',
      ),
    ).toBe('it leads to elsewhere/extensions.json through a link');
    for (const path of [
      '.vscode/settings.json',
      '.vscode/tasks.json',
      '.git/extensions.json',
      'extensions.json',
      '.vscode/sub/extensions.json',
    ]) {
      expect(settingsWriteProblem(path, path)).toBe(
        'it is not .vscode/extensions.json',
      );
    }
  });
});
