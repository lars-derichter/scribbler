// Screenshots for the README and the docs, in docs/images/: lossless WebP
// stills, an animated WebP for the split, all in Scribbler Paper. Drives the
// installed VS Code with Playwright, in a throwaway profile with this repo's
// VSIX and Scribbler Theme installed, on copies of the demo project in
// scripts/screenshots/. The shot list is docs/images/SHOTLIST.md. Not run in
// CI.
//
// Needs macOS (Quick Look renders the Word document of the export shot),
// Courier Prime installed, cwebp and img2webp (MacPorts webp), ffmpeg, pandoc
// and git.
//
// Usage: npm run screenshots [-- <shot> ...]
//   With shot names (hero, set-label, …), only those are taken.
// VSCODE_APP overrides the VS Code app (default: /Applications/Visual Studio
// Code.app). SCRIBBLER_THEME_VSIX installs Scribbler Theme from that VSIX
// instead of the Marketplace.

import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';
import { format } from 'prettier';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = join(root, 'scripts/screenshots');
const out = join(root, 'docs/images');
const app = process.env.VSCODE_APP ?? '/Applications/Visual Studio Code.app';
const executable = join(app, 'Contents/MacOS/Code');
const cli = join(app, 'Contents/Resources/app/bin/code');
const size = { width: 1280, height: 800 };
// A lossless still above this many bytes is saved lossy instead.
const LOSSLESS_LIMIT = 600 * 1024;

const tmp = mkdtempSync(join(tmpdir(), 'scribbler-shots-'));
const extDir = join(tmp, 'ext');
const base = join(tmp, 'base');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function settings(extra = {}) {
  return {
    'workbench.colorTheme': 'scribbler-paper',
    'window.autoDetectColorScheme': false,
    'workbench.startupEditor': 'none',
    'workbench.tips.enabled': false,
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    'workbench.layoutControl.enabled': false,
    'workbench.editor.enablePreview': false,
    'window.restoreWindows': 'none',
    'window.commandCenter': false,
    'window.title': '${dirty}${activeEditorShort}${separator}${rootName}',
    'chat.disableAIFeatures': true,
    'security.workspace.trust.enabled': false,
    'telemetry.telemetryLevel': 'off',
    'update.mode': 'none',
    'extensions.autoCheckUpdates': false,
    'extensions.autoUpdate': false,
    'extensions.ignoreRecommendations': true,
    'git.enabled': false,
    'scm.diffDecorations': 'none',
    'breadcrumbs.enabled': false,
    'files.simpleDialog.enable': true,
    'window.dialogStyle': 'custom',
    'editor.lightbulb.enabled': 'off',
    'editor.minimap.enabled': false,
    'editor.stickyScroll.enabled': false,
    'zenMode.fullScreen': false,
    'zenMode.centerLayout': true,
    'zenMode.showTabs': 'none',
    'zenMode.hideLineNumbers': true,
    'zenMode.silentNotifications': true,
    '[markdown]': {
      'editor.fontFamily': "'Courier Prime', 'Courier New', monospace",
      'editor.fontSize': 16,
      'editor.lineHeight': 1.6,
      'editor.wordWrap': 'wordWrapColumn',
      'editor.wordWrapColumn': 76,
      'editor.lineNumbers': 'off',
      'editor.renderLineHighlight': 'none',
      'editor.guides.indentation': false,
      'editor.glyphMargin': false,
      'editor.folding': false,
      'editor.occurrencesHighlight': 'off',
      'editor.selectionHighlight': false,
      'editor.quickSuggestions': {
        other: false,
        comments: false,
        strings: false,
      },
      'editor.padding.top': 24,
    },
    ...extra,
  };
}

// ----- The demo project -------------------------------------------------

// The demo project's markdown is wrapped at 80 for this repository; in the
// shots it is wrapped at the project's own width, 76, as Prettier would.
async function rewrap(file) {
  const text = readFileSync(file, 'utf8');
  writeFileSync(
    file,
    await format(text, {
      parser: 'markdown',
      proseWrap: 'always',
      printWidth: 76,
    }),
  );
}

async function rewrapAll(folder) {
  for (const entry of readdirSync(folder, { recursive: true })) {
    const file = join(folder, entry);
    if (entry.endsWith('.md') && statSync(file).isFile()) await rewrap(file);
  }
}

function git(args, env = {}) {
  execFileSync('git', args, {
    cwd: base,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

// A save point as Scribbler makes it: a commit with its trailer (see
// src/core/git/parse.ts), dated `hoursAgo` hours back.
function savePoint(name, hoursAgo) {
  const date = new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();
  git(['add', '-A', '--', '.']);
  git(
    [
      '-c',
      'user.name=A. Writer',
      '-c',
      'user.email=writer@example.com',
      'commit',
      '--quiet',
      '-m',
      `${name}\n\nScribbler-Save-Point: .`,
    ],
    { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  );
}

// The base project: the demo project with a history of four save points.
// Earlier versions of four scribbles are in scripts/screenshots/history/.
async function makeBase() {
  cpSync(join(source, 'project'), base, { recursive: true });
  const history = join(tmp, 'history');
  cpSync(join(source, 'history'), history, { recursive: true });
  await rewrapAll(base);
  await rewrapAll(history);
  writeFileSync(
    join(base, '.editorconfig'),
    '# Prettier reads max_line_length as printWidth.\n\n[*.md]\nmax_line_length = 76\n',
  );
  writeFileSync(join(base, '.gitignore'), 'build/\n.DS_Store\n');

  const final = {};
  const older = ['the-boat', 'arrival', 'the-storm', 'the-keeper'];
  for (const name of older) {
    final[name] = readFileSync(join(base, 'draft', `${name}.md`), 'utf8');
  }
  const use = (names) => {
    for (const name of older) {
      const from = names.includes(name)
        ? join(history, `${name}.md`)
        : undefined;
      writeFileSync(
        join(base, 'draft', `${name}.md`),
        from ? readFileSync(from, 'utf8') : final[name],
      );
    }
  };

  git(['init', '--quiet', '--initial-branch=main']);
  use(older);
  savePoint('Start', 75);
  use(['the-storm', 'the-keeper']);
  savePoint('First draft of Arrival', 50);
  use(['the-keeper']);
  savePoint('Storm rewritten', 6);
  use([]);
  savePoint("Cut the keeper's backstory", 0.7);
}

// ----- VS Code ----------------------------------------------------------

function install() {
  const vsix = join(tmp, 'scribbler.vsix');
  execFileSync('npx', ['vsce', 'package', '--out', vsix], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const theme =
    process.env.SCRIBBLER_THEME_VSIX ?? 'lars-derichter.scribbler-theme';
  for (const ext of [vsix, theme]) {
    execFileSync(
      cli,
      [
        '--user-data-dir',
        join(tmp, 'install'),
        '--extensions-dir',
        extDir,
        '--install-extension',
        ext,
      ],
      { stdio: 'ignore' },
    );
  }
}

// Each shot gets its own copy of the project and a fresh profile, so no
// state (layout, Zen, workspace state) leaks from one shot into the next.
// `files` maps paths in the project to text written there before launch.
// The folder is numbered, not named after the shot: VS Code's IPC socket is in
// the profile, and macOS refuses a socket path over 103 characters.
let launches = 0;
async function withVSCode(name, { open = [], extra = {}, files = {} }, shoot) {
  const dir = join(tmp, String(++launches));
  const project = join(dir, 'lighthouse');
  const userDir = join(dir, 'user');
  cpSync(base, project, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(project, path, '..'), { recursive: true });
    writeFileSync(join(project, path), text);
  }
  mkdirSync(join(userDir, 'User'), { recursive: true });
  writeFileSync(
    join(userDir, 'User/settings.json'),
    JSON.stringify(settings(extra), null, 2),
  );
  const vscode = await electron.launch({
    executablePath: executable,
    args: [
      '--user-data-dir',
      userDir,
      '--extensions-dir',
      extDir,
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-workspace-trust',
      project,
      ...open.map((file) => join(project, file)),
    ],
  });
  try {
    const page = await vscode.firstWindow();
    await vscode.evaluate(({ BrowserWindow }, { width, height }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.setContentSize(width, height);
      win.center();
    }, size);
    const ui = new UI(page, project);
    await ui.outlineRow('Draft').waitFor({ timeout: 60000 });
    await wait(2500);
    await shoot(ui);
  } finally {
    await vscode.close();
  }
}

class UI {
  constructor(page, project) {
    this.page = page;
    this.project = project;
  }

  pane(title) {
    return this.page
      .locator('.pane')
      .filter({ has: this.page.locator('.pane-header', { hasText: title }) });
  }

  outline() {
    return this.pane('Scribbler').locator('.monaco-list').first();
  }

  outlineRow(title) {
    return this.outline()
      .locator('.monaco-list-row')
      .filter({ has: this.page.getByText(title, { exact: true }) })
      .first();
  }

  // Expands every collapsed node of the outline except the Trash.
  async expandOutline() {
    for (let round = 0; round < 10; round++) {
      const rows = this.outline().locator(
        '.monaco-list-row[aria-expanded="false"]',
      );
      const count = await rows.count();
      let clicked = false;
      for (let i = 0; i < count; i++) {
        const row = rows.nth(i);
        if ((await row.getAttribute('aria-label'))?.startsWith('Trash')) {
          continue;
        }
        await row.locator('.monaco-tl-twistie').click();
        await wait(300);
        clicked = true;
        break;
      }
      if (!clicked) return;
    }
  }

  // Drags the top edge of a pane's header by `dy` pixels: down gives the
  // pane above it more room.
  async dragPaneTop(title, dy) {
    const header = await this.box(this.pane(title).locator('.pane-header'));
    const x = header.x + header.width / 2;
    await this.page.mouse.move(x, header.y);
    await this.page.mouse.down();
    for (let step = 1; step <= 10; step++) {
      await this.page.mouse.move(x, header.y + (dy * step) / 10);
    }
    await this.page.mouse.up();
    await wait(600);
  }

  // Drags the edge between the side bar and the editor by `dx` pixels.
  async widenSidebar(dx) {
    const bar = await this.box(this.page.locator('.part.sidebar'));
    const x = bar.x + bar.width + 1;
    const y = bar.y + bar.height / 2;
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    for (let step = 1; step <= 10; step++) {
      await this.page.mouse.move(x + (dx * step) / 10, y);
    }
    await this.page.mouse.up();
    await wait(600);
  }

  async setPane(title, expanded) {
    const header = this.pane(title).locator('.pane-header').first();
    const now = (await header.getAttribute('aria-expanded')) === 'true';
    if (now !== expanded) {
      await header.click();
      await wait(600);
    }
  }

  async palette(command) {
    await this.page.keyboard.press('F1');
    const input = this.page.locator('.quick-input-widget input').first();
    await input.waitFor();
    await this.page.keyboard.type(command);
    await wait(800);
    await this.page.keyboard.press('Enter');
    await wait(1200);
  }

  async quickPickVisible() {
    await this.page
      .locator('.quick-input-widget .quick-input-list .monaco-list-row')
      .first()
      .waitFor();
    await wait(600);
  }

  async goToLine(line) {
    await this.page.keyboard.press('Control+G');
    await this.page.keyboard.type(String(line));
    await this.page.keyboard.press('Enter');
    await wait(400);
  }

  // The 1-based line of the first line of `file` that starts with `text`.
  lineOf(file, text) {
    const lines = readFileSync(join(this.project, file), 'utf8').split('\n');
    return lines.findIndex((l) => l.startsWith(text)) + 1;
  }

  async parkMouse() {
    await this.page.mouse.move(size.width - 2, size.height / 2);
    await wait(300);
  }

  async box(locator) {
    return locator.first().boundingBox();
  }

  async shot(name, clip, { park = true } = {}) {
    if (park) await this.parkMouse();
    const png = join(tmp, `${name}.png`);
    await this.page.screenshot({ path: png, clip });
    return png;
  }
}

// ----- Saving -----------------------------------------------------------

function webp(png, name) {
  const file = join(out, `${name}.webp`);
  execFileSync('cwebp', ['-quiet', '-lossless', '-m', '6', png, '-o', file]);
  if (statSync(file).size > LOSSLESS_LIMIT) {
    execFileSync('cwebp', ['-quiet', '-q', '90', '-m', '6', png, '-o', file]);
    console.log(`docs/images/${name}.webp (lossy: lossless was too large)`);
  } else {
    console.log(`docs/images/${name}.webp`);
  }
}

// ----- The shots --------------------------------------------------------

// The recommendations the writing setup writes for this project
// (SETUP_RECOMMENDATIONS in src/core/writingSetup.ts, and the dictionary
// for its lang, en-GB).
const RECOMMENDATIONS = [
  'lars-derichter.scribbler',
  'lars-derichter.scribbler-theme',
  'esbenp.prettier-vscode',
  'davidanson.vscode-markdownlint',
  'yzhang.markdown-all-in-one',
  'streetsidesoftware.code-spell-checker',
  'streetsidesoftware.code-spell-checker-british-english',
];

// A clip around `box`, `margin` pixels wider on every side.
function around(box, margin = 16) {
  return {
    x: Math.max(0, box.x - margin),
    y: Math.max(0, box.y - margin),
    width: box.width + 2 * margin,
    height: box.height + 2 * margin,
  };
}

// A clip from the left edge of the window to the right edge of `box`.
function leftOf(box, margin = 16) {
  return {
    x: 0,
    y: 0,
    width: Math.min(size.width, box.x + box.width + margin),
    height: size.height,
  };
}

const shots = {
  // The outline with statuses, label colours and a word target, the
  // Inspector on a scribble that inherits its label, the status bar.
  async hero() {
    await withVSCode('hero', {}, async (ui) => {
      await ui.setPane('Review', false);
      await ui.expandOutline();
      await ui.dragPaneTop('Inspector', 150);
      await ui.outlineRow('The Keeper').click();
      await wait(2500);
      webp(await ui.shot('hero'), 'hero-outline');
    });
  },

  // Set Label… on The Keeper, with the inherited value and New Label….
  async 'set-label'() {
    await withVSCode('set-label', {}, async (ui) => {
      await ui.expandOutline();
      await ui.outlineRow('The Keeper').click();
      await wait(1500);
      await ui.outlineRow('The Keeper').click();
      await ui.palette('Scribbler: Set Label');
      await ui.quickPickVisible();
      const pick = await ui.box(ui.page.locator('.quick-input-widget'));
      const clip = { ...leftOf(pick), height: 560 };
      webp(await ui.shot('set-label', clip), 'set-label');
    });
  },

  // Chapter One in the Scroll, the outline following the cursor.
  async scroll() {
    await withVSCode('scroll', {}, async (ui) => {
      await ui.expandOutline();
      await ui.setPane('Inspector', false);
      await ui.setPane('Review', false);
      await ui.outlineRow('Arrival').click();
      await wait(1000);
      await ui.palette('View: Close All Editors');
      await ui.outlineRow('Arrival').click();
      await ui.palette('View: Close All Editors');
      await ui.palette('Scribbler: Open as Scroll');
      await wait(2500);
      await ui.page.locator('.monaco-editor .view-lines').first().click();
      await ui.page.keyboard.press('Meta+F');
      await ui.page.keyboard.type('The engine coughed');
      await ui.page.keyboard.press('Escape');
      await ui.page.keyboard.press('ArrowRight');
      await ui.page.keyboard.press('Home');
      await wait(2000);
      webp(await ui.shot('scroll'), 'scroll');
    });
  },

  // A scene in Zen mode: the page centred, nothing beside it.
  async zen() {
    await withVSCode('zen', { open: ['draft/the-boat.md'] }, async (ui) => {
      await ui.page.locator('.monaco-editor .view-lines').first().click();
      await ui.palette('Scribbler: Toggle Zen Mode');
      await wait(2500);
      await ui.goToLine(ui.lineOf('draft/the-boat.md', '"He did.'));
      await ui.page.keyboard.press('End');
      await wait(1500);
      webp(await ui.shot('zen'), 'zen');
    });
  },

  // Split at Cursor, as an animation: the cursor before `## Morning`, the
  // split, the new scribble in the outline and the Undo notification.
  async split() {
    await withVSCode('split', {}, async (ui) => {
      await ui.setPane('Inspector', false);
      await ui.setPane('Review', false);
      await ui.expandOutline();
      await ui.outlineRow('The Return').click();
      await wait(1500);
      await ui.goToLine(ui.lineOf('draft/the-return.md', '## Morning'));
      await ui.page.keyboard.press('Home');
      await ui.parkMouse();
      await wait(800);
      const frames = [];
      const frame = async () => {
        const png = join(
          tmp,
          `split-${String(frames.length).padStart(3, '0')}.png`,
        );
        await ui.page.screenshot({ path: png, scale: 'css' });
        frames.push(png);
      };
      for (let i = 0; i < 12; i++) await frame();
      await ui.page.keyboard.press('Meta+Alt+K');
      for (let i = 0; i < 30; i++) await frame();
      animate(frames, 'split');
    });
  },

  // The Export… quick pick with the presets, beside the Word document that
  // the Manuscript (Word) preset made, as Quick Look shows it.
  async export() {
    await withVSCode('export', { open: ['draft/arrival.md'] }, async (ui) => {
      await ui.setPane('Review', false);
      await ui.palette('Scribbler: Export…');
      await ui.quickPickVisible();
      await ui.page.keyboard.type('Manuscript (Word)');
      await wait(500);
      await ui.page.keyboard.press('Enter');
      const docx = join(ui.project, 'build/manuscript.docx');
      for (let i = 0; i < 60 && !existsSync(docx); i++) await wait(500);
      if (!existsSync(docx)) throw new Error('No build/manuscript.docx');
      await wait(1500);
      await ui.palette('Notifications: Clear All Notifications');
      await ui.palette('Scribbler: Export…');
      await ui.quickPickVisible();
      const png = await ui.shot('export-vscode');
      execFileSync('qlmanage', ['-t', '-s', '1480', '-o', tmp, docx], {
        stdio: 'ignore',
      });
      const page = join(tmp, 'manuscript.docx.png');
      const joined = join(tmp, 'export.png');
      execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-y',
        '-i',
        png,
        '-i',
        page,
        '-filter_complex',
        '[1:v]pad=iw+120:1600:60:60:color=0xEDEAE2[d];[0:v][d]hstack',
        joined,
      ]);
      webp(joined, 'export');
    });
  },

  // The Save Points view, and an earlier version of The Keeper in a diff
  // with Restore This Version.
  async 'save-points'() {
    const extra = { 'diffEditor.renderSideBySide': false };
    await withVSCode('save-points', { extra }, async (ui) => {
      await ui.setPane('Inspector', false);
      await ui.setPane('Review', false);
      await ui.setPane('Save Points', true);
      await ui.widenSidebar(90);
      await ui.expandOutline();
      await ui.outlineRow('The Keeper').click();
      await wait(1500);
      await ui.palette('Scribbler: Show Earlier Versions…');
      await ui.quickPickVisible();
      await ui.page.keyboard.press('Enter');
      await wait(3000);
      await ui.parkMouse();
      await ui.page
        .locator('.editor-actions [aria-label^="Restore This Version"]')
        .first()
        .hover();
      await wait(2000);
      const png = await ui.shot('save-points', undefined, { park: false });
      webp(png, 'save-points');
    });
  },

  // CriticMarkup in The Storm, and the Review view listing the marks.
  async review() {
    await withVSCode('review', { open: ['draft/the-storm.md'] }, async (ui) => {
      await ui.setPane('Inspector', false);
      await ui.page.locator('.monaco-editor .view-lines').first().click();
      await ui.goToLine(ui.lineOf('draft/the-storm.md', '# The Storm'));
      await wait(1500);
      webp(await ui.shot('review'), 'review');
    });
  },

  // The titles Scribbler suggests after `[[`.
  async links() {
    await withVSCode('links', { open: ['draft/the-letter.md'] }, async (ui) => {
      await ui.setPane('Inspector', false);
      await ui.page.locator('.monaco-editor .view-lines').first().click();
      await ui.page.keyboard.press('Meta+End');
      await ui.page.keyboard.type('\n\nShe wrote nothing about [[');
      await ui.page
        .locator('.suggest-widget .monaco-list-row')
        .first()
        .waitFor();
      await wait(1200);
      webp(await ui.shot('links'), 'links');
    });
  },

  // VS Code's offer to install the recommended extensions, which it makes
  // when a project with the writing setup opens.
  async recommendations() {
    const options = {
      extra: { 'extensions.ignoreRecommendations': false },
      files: {
        '.vscode/extensions.json': JSON.stringify(
          { recommendations: RECOMMENDATIONS },
          null,
          2,
        ),
      },
    };
    await withVSCode('recommendations', options, async (ui) => {
      const toast = ui.page
        .locator('.notification-toast')
        .filter({ hasText: 'recommended extensions' });
      await toast.waitFor({ timeout: 60000 });
      await wait(1500);
      const clip = around(await ui.box(toast), 6);
      webp(await ui.shot('recommendations', clip), 'recommendations');
    });
  },

  // A folder of notes imported into Notes: the new scribbles in the outline
  // and the notification with Undo.
  async import() {
    await withVSCode('import', {}, async (ui) => {
      const notes = join(tmp, 'import', 'old-notes');
      cpSync(join(source, 'notes'), notes, { recursive: true });
      await ui.setPane('Inspector', false);
      await ui.setPane('Review', false);
      await ui.palette('Scribbler: Import Markdown…');
      await ui.quickPickVisible();
      await ui.page.keyboard.type('Notes');
      await wait(400);
      await ui.page.keyboard.press('Enter');
      await wait(1200);
      const input = ui.page.locator('.quick-input-widget input').first();
      await input.fill(notes);
      await wait(800);
      await ui.page.keyboard.press('Enter');
      await wait(1500);
      await ui.page
        .locator('.monaco-dialog-box .monaco-button', { hasText: 'Import' })
        .first()
        .click();
      await wait(3000);
      await ui.expandOutline();
      await ui.outlineRow('Draft').locator('.monaco-tl-twistie').click();
      await ui.outlineRow('Ideas').click();
      await wait(1500);
      webp(await ui.shot('import'), 'import');
    });
  },
};

// Frames to an animated WebP at 8 frames a second, the last frame held.
function animate(frames, name) {
  const file = join(out, `${name}.webp`);
  const last = frames.pop();
  execFileSync('img2webp', [
    '-loop',
    '0',
    '-lossy',
    '-q',
    '85',
    '-m',
    '6',
    '-d',
    '125',
    ...frames,
    '-d',
    '2500',
    last,
    '-o',
    file,
  ]);
  console.log(`docs/images/${name}.webp`);
}

try {
  mkdirSync(out, { recursive: true });
  const wanted = process.argv.slice(2);
  for (const name of wanted) {
    if (!shots[name]) throw new Error(`No shot called ${name}`);
  }
  await makeBase();
  install();
  for (const [name, take] of Object.entries(shots)) {
    if (wanted.length === 0 || wanted.includes(name)) await take();
  }
} finally {
  if (process.env.KEEP_SHOTS_TMP) console.log(`Kept ${tmp}`);
  else rmSync(tmp, { recursive: true, force: true });
}
