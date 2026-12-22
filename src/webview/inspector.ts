/**
 * The Inspector webview. Renders the state the extension pushes and sends
 * edits back; it keeps no state of its own beyond what is being typed, and
 * even that goes to the extension as it is typed.
 */
import {
  type ExtensionMessage,
  INHERIT_VALUE,
  type InspectorState,
  type MetaField,
  type ProgressInfo,
  type ProjectState,
  type ScribblesState,
  type SelectField,
  type WebviewMessage,
} from '../core/inspectorProtocol';
import { parseTarget } from '../core/wordTarget';
import { countedSuffix } from '../core/words';

declare function acquireVsCodeApi(): {
  postMessage(message: WebviewMessage): void;
};

const api = acquireVsCodeApi();
const MIXED = '\u0000mixed';

const root = document.getElementById('root') as HTMLElement;
root.innerHTML = `
<p id="empty" class="empty" hidden></p>

<form id="scribbles" class="inspector" hidden novalidate>
  <ul id="warnings" class="warnings" hidden></ul>
  <div class="field">
    <label for="title">Title</label>
    <input id="title" type="text" spellcheck="true">
    <div id="title-note" class="note" hidden>Select one scribble to rename it.</div>
  </div>
  <div class="field">
    <label for="synopsis">Synopsis</label>
    <textarea id="synopsis" rows="2" spellcheck="true"></textarea>
  </div>
  <div class="field">
    <label for="status">Status</label>
    <div class="control">
      <span id="status-icon" class="codicon codicon-blank" aria-hidden="true"></span>
      <select id="status" aria-describedby="status-note"></select>
    </div>
    <div id="status-note" class="note"></div>
  </div>
  <div class="field">
    <label for="label">Label</label>
    <div class="control">
      <span id="label-swatch" class="swatch" aria-hidden="true"></span>
      <select id="label" aria-describedby="label-note"></select>
      <button id="new-label" type="button" class="icon-button" title="New Label…" aria-label="New label"><span class="codicon codicon-add" aria-hidden="true"></span></button>
    </div>
    <div id="label-note" class="note"></div>
  </div>
  <div class="field">
    <label for="include">Include in export</label>
    <select id="include" aria-describedby="include-note"></select>
    <div id="include-note" class="note"></div>
  </div>
  <div class="field">
    <label for="target">Word target</label>
    <input id="target" type="text" inputmode="numeric" placeholder="No target" aria-describedby="target-error">
    <div id="target-error" class="note error" role="alert" hidden></div>
  </div>
  <dl class="facts">
    <dt>Words</dt><dd id="words"></dd>
    <dt id="total-label">Including children</dt><dd id="total"></dd>
  </dl>
  <div id="progress" class="progress-field" hidden>
    <div class="progress" role="progressbar" aria-labelledby="progress-text" aria-valuemin="0" aria-valuemax="100"><div class="bar"></div></div>
    <div id="progress-text" class="note"></div>
  </div>
  <section id="backlinks" class="field" aria-labelledby="backlinks-label" hidden>
    <h3 id="backlinks-label" class="field-label">Linked from</h3>
    <ul id="backlinks-list" class="backlinks"></ul>
    <div id="backlinks-none" class="note">No wikilink leads here yet.</div>
  </section>
</form>

<form id="project" class="inspector" hidden novalidate>
  <h2 id="project-title"></h2>
  <dl class="facts">
    <dt>Words</dt><dd id="project-words"></dd>
    <dt id="session-label">Today</dt><dd id="session-words"></dd>
  </dl>
  <div class="field">
    <label for="project-target">Project target</label>
    <input id="project-target" type="text" inputmode="numeric" placeholder="No target" aria-describedby="project-target-error project-progress-text">
    <div id="project-target-error" class="note error" role="alert" hidden></div>
    <div id="project-progress" class="progress-field" hidden>
      <div class="progress" role="progressbar" aria-labelledby="project-progress-text" aria-valuemin="0" aria-valuemax="100"><div class="bar"></div></div>
      <div id="project-progress-text" class="note"></div>
    </div>
  </div>
  <div class="field">
    <label for="session-target">Session target</label>
    <input id="session-target" type="text" inputmode="numeric" placeholder="No target" aria-describedby="session-target-error session-progress-text">
    <div id="session-target-error" class="note error" role="alert" hidden></div>
    <div id="session-progress" class="progress-field" hidden>
      <div class="progress" role="progressbar" aria-labelledby="session-progress-text" aria-valuemin="0" aria-valuemax="100"><div class="bar"></div></div>
      <div id="session-progress-text" class="note"></div>
    </div>
  </div>
  <p class="note">Select a scribble in the outline to see and change its metadata.</p>
</form>`;

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const views = {
  empty: byId<HTMLParagraphElement>('empty'),
  scribbles: byId<HTMLFormElement>('scribbles'),
  project: byId<HTMLFormElement>('project'),
};
const fields = {
  warnings: byId<HTMLUListElement>('warnings'),
  title: byId<HTMLInputElement>('title'),
  titleNote: byId<HTMLDivElement>('title-note'),
  synopsis: byId<HTMLTextAreaElement>('synopsis'),
  status: byId<HTMLSelectElement>('status'),
  statusIcon: byId<HTMLSpanElement>('status-icon'),
  statusNote: byId<HTMLDivElement>('status-note'),
  label: byId<HTMLSelectElement>('label'),
  labelSwatch: byId<HTMLSpanElement>('label-swatch'),
  newLabel: byId<HTMLButtonElement>('new-label'),
  labelNote: byId<HTMLDivElement>('label-note'),
  include: byId<HTMLSelectElement>('include'),
  includeNote: byId<HTMLDivElement>('include-note'),
  target: byId<HTMLInputElement>('target'),
  targetError: byId<HTMLDivElement>('target-error'),
  words: byId<HTMLElement>('words'),
  totalLabel: byId<HTMLElement>('total-label'),
  total: byId<HTMLElement>('total'),
  progress: byId<HTMLDivElement>('progress'),
  backlinks: byId<HTMLElement>('backlinks'),
  backlinksList: byId<HTMLUListElement>('backlinks-list'),
  backlinksNone: byId<HTMLDivElement>('backlinks-none'),
  projectTitle: byId<HTMLHeadingElement>('project-title'),
  projectWords: byId<HTMLElement>('project-words'),
  sessionLabel: byId<HTMLElement>('session-label'),
  sessionWords: byId<HTMLElement>('session-words'),
  projectTarget: byId<HTMLInputElement>('project-target'),
  projectTargetError: byId<HTMLDivElement>('project-target-error'),
  projectProgress: byId<HTMLDivElement>('project-progress'),
  sessionTarget: byId<HTMLInputElement>('session-target'),
  sessionTargetError: byId<HTMLDivElement>('session-target-error'),
  sessionProgress: byId<HTMLDivElement>('session-progress'),
};

let state: InspectorState = { kind: 'empty', message: '' };

/**
 * True while the synopsis has typing the extension has as a draft but not
 * as a commit: leaving the field commits it.
 */
let synopsisEdited = false;

function post(message: WebviewMessage): void {
  api.postMessage(message);
}

function selectionKey(current: InspectorState): string {
  return current.kind === 'scribbles'
    ? `${current.projectKey}|${current.ids.join(',')}`
    : current.kind === 'project'
      ? current.projectKey
      : '';
}

// ---------------------------------------------------------------------------
// Rendering

function render(next: InspectorState): void {
  const sameSelection = selectionKey(next) === selectionKey(state);
  if (!sameSelection) {
    // The extension writes the draft of the previous selection.
    synopsisEdited = false;
  }
  state = next;
  views.empty.hidden = next.kind !== 'empty';
  views.scribbles.hidden = next.kind !== 'scribbles';
  views.project.hidden = next.kind !== 'project';
  if (next.kind === 'empty') {
    views.empty.textContent = next.message;
  } else if (next.kind === 'scribbles') {
    renderScribbles(next, sameSelection);
  } else {
    renderProject(next, sameSelection);
  }
}

/**
 * Text fields whose value was just sent to the extension. The next state
 * shows what was applied, also in a focused field: a failed or adjusted
 * commit must not leave the typed text looking applied.
 */
const committed = new Set<HTMLInputElement | HTMLTextAreaElement>();

/** Sets an input's value unless the writer is typing in it. */
function setText(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
  keepTyping: boolean,
): void {
  const wasCommitted = committed.delete(input);
  if (keepTyping && document.activeElement === input && !wasCommitted) {
    return;
  }
  input.value = value;
}

function renderScribbles(next: ScribblesState, sameSelection: boolean): void {
  const warnings =
    next.disabled === undefined
      ? next.warnings
      : [next.disabled, ...next.warnings];
  fields.warnings.replaceChildren(
    ...warnings.map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }),
  );
  fields.warnings.hidden = warnings.length === 0;

  setText(fields.title, next.title, sameSelection);
  fields.title.disabled = !next.titleEditable || next.disabled !== undefined;
  fields.titleNote.hidden = next.titleEditable;
  // Across projects nothing can be changed here: every control is off.
  for (const control of [
    fields.synopsis,
    fields.status,
    fields.label,
    fields.newLabel,
    fields.include,
    fields.target,
  ]) {
    control.disabled = next.disabled !== undefined;
  }

  setText(fields.synopsis, next.synopsis ?? '', sameSelection);
  fields.synopsis.placeholder = next.synopsis === null ? 'Mixed' : '';
  grow(fields.synopsis);

  renderSelect(fields.status, fields.statusNote, next.status, sameSelection);
  fields.statusIcon.className = `codicon codicon-${next.status.icon ?? 'blank'}`;
  renderSelect(fields.label, fields.labelNote, next.label, sameSelection);
  fields.labelSwatch.hidden = next.label.color === undefined;
  fields.labelSwatch.style.backgroundColor = next.label.color
    ? themeColor(next.label.color)
    : '';
  renderSelect(fields.include, fields.includeNote, next.include, sameSelection);

  if (!sameSelection) {
    resetTarget(fields.target, fields.targetError, next.target);
  }
  setText(
    fields.target,
    typeof next.target === 'number' ? String(next.target) : '',
    sameSelection,
  );
  fields.target.placeholder = next.target === null ? 'Mixed' : 'No target';

  fields.words.textContent = next.words;
  fields.total.textContent = next.totalWords ?? '';
  fields.total.hidden = next.totalWords === undefined;
  fields.totalLabel.hidden = next.totalWords === undefined;
  renderProgress(fields.progress, next.progress);
  renderBacklinks(next);
}

/** The Linked From list: a button per scribble, which opens it. */
function renderBacklinks(next: ScribblesState): void {
  const links = next.linkedFrom;
  fields.backlinks.hidden = links === undefined;
  fields.backlinksNone.hidden = (links?.length ?? 0) > 0;
  fields.backlinksList.replaceChildren(
    ...(links ?? []).map((link) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'link-button';
      button.textContent = link.title;
      button.title = `Open '${link.title}'`;
      button.addEventListener('click', () =>
        post({
          type: 'openScribble',
          projectKey: next.projectKey,
          id: link.id,
        }),
      );
      item.append(button);
      if (link.place !== '') {
        const place = document.createElement('span');
        place.className = 'note';
        place.textContent = ` ${link.place}`;
        item.append(place);
      }
      return item;
    }),
  );
}

/** What each select was last drawn from, to skip drawing it again. */
const drawn = new WeakMap<HTMLSelectElement, string>();

/**
 * The value a select's last write sent, until the next state draws it:
 * leaving the select right after a mouse choice must not send it again.
 */
const sent = new WeakMap<HTMLSelectElement, string>();

/**
 * True for a key that opens a closed select's list in Chromium: Space,
 * Alt+Down, Alt+Up and F4 everywhere, and the plain arrow keys on macOS,
 * where they never change the value of a closed select.
 */
function opensList(event: KeyboardEvent): boolean {
  const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
  return (
    event.key === ' ' ||
    (arrow && (event.altKey || navigator.platform.startsWith('Mac'))) ||
    (event.key === 'F4' && !event.altKey && !event.ctrlKey)
  );
}

/**
 * Selects the writer is moving through with keys that change the value
 * without choosing it (see the select handlers below).
 */
const browsing = new Set<HTMLSelectElement>();

function renderSelect(
  select: HTMLSelectElement,
  note: HTMLElement,
  field: SelectField,
  sameSelection: boolean,
): void {
  // Every pause in typing pushes a new state for the word count; rebuilding
  // unchanged options would also close a select the writer has open. Another
  // selection always draws: a value the keys moved to belongs to the
  // scribbles that were selected, and must not be written to the new ones.
  const key = JSON.stringify(field);
  if (sameSelection && drawn.get(select) === key) {
    return;
  }
  drawn.set(select, key);
  sent.delete(select);
  browsing.delete(select);
  const options = field.options.map(({ value, label }) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  });
  if (field.value === null) {
    const mixed = document.createElement('option');
    mixed.value = MIXED;
    mixed.textContent = 'Mixed';
    mixed.disabled = true;
    options.unshift(mixed);
  }
  select.replaceChildren(...options);
  select.value = field.value ?? MIXED;
  note.textContent = field.note ?? '';
  note.hidden = field.note === undefined;
}

function renderProject(next: ProjectState, sameSelection: boolean): void {
  fields.projectTitle.textContent = next.title;
  fields.projectWords.textContent = `${next.words}${countedSuffix(next.counted)}`;
  fields.sessionWords.textContent = next.sessionWords ?? '';
  fields.sessionWords.hidden = next.sessionWords === undefined;
  fields.sessionLabel.hidden = next.sessionWords === undefined;
  if (!sameSelection) {
    resetTarget(fields.projectTarget, fields.projectTargetError, undefined);
    resetTarget(fields.sessionTarget, fields.sessionTargetError, undefined);
  }
  setText(
    fields.projectTarget,
    next.projectTarget === undefined ? '' : String(next.projectTarget),
    sameSelection,
  );
  setText(
    fields.sessionTarget,
    next.sessionTarget === undefined ? '' : String(next.sessionTarget),
    sameSelection,
  );
  renderProgress(fields.projectProgress, next.projectProgress);
  renderProgress(fields.sessionProgress, next.sessionProgress);
}

function renderProgress(
  container: HTMLElement,
  info: ProgressInfo | undefined,
): void {
  container.hidden = info === undefined;
  if (!info) {
    return;
  }
  const bar = container.querySelector<HTMLElement>('.progress');
  const fill = container.querySelector<HTMLElement>('.bar');
  const text = container.querySelector<HTMLElement>('.note');
  const percent = Math.round(info.fraction * 100);
  bar?.setAttribute('aria-valuenow', String(percent));
  if (fill) {
    fill.style.width = `${percent}%`;
  }
  if (text) {
    text.textContent = info.text;
  }
}

/** `charts.red` as the CSS variable VS Code defines for it. */
function themeColor(id: string): string {
  return `var(--vscode-${id.replace(/\./g, '-')})`;
}

/** Grows a textarea with its content. */
function grow(textarea: HTMLTextAreaElement): void {
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight + 2}px`;
}

// ---------------------------------------------------------------------------
// Editing

function setMeta(field: MetaField, value: string | number | null): void {
  if (state.kind !== 'scribbles') {
    return;
  }
  post({
    type: 'setMeta',
    projectKey: state.projectKey,
    ids: state.ids,
    field,
    value,
  });
}

/** Commits the typed synopsis, when there is typing to commit. */
function commitSynopsis(): void {
  if (!synopsisEdited || state.kind !== 'scribbles') {
    return;
  }
  synopsisEdited = false;
  committed.add(fields.synopsis);
  setMeta('synopsis', fields.synopsis.value);
}

/**
 * Reads a word target field. An invalid entry shows why under the field
 * and stays for the writer to fix; it returns undefined.
 */
function readTarget(
  input: HTMLInputElement,
  error: HTMLElement,
): number | null | undefined {
  const result = parseTarget(input.value);
  error.hidden = result.ok;
  error.textContent = result.ok ? '' : result.error;
  if (result.ok) {
    input.removeAttribute('aria-invalid');
    return result.value;
  }
  input.setAttribute('aria-invalid', 'true');
  return undefined;
}

/** Shows `value` in a target field again and clears its error. */
function resetTarget(
  input: HTMLInputElement,
  error: HTMLElement,
  value: number | null | undefined,
): void {
  input.value = typeof value === 'number' ? String(value) : '';
  input.removeAttribute('aria-invalid');
  error.hidden = true;
}

/**
 * Word target fields commit on Enter or when the writer leaves them, not
 * on every keystroke; Escape restores the current value.
 */
function onTargetCommit(
  input: HTMLInputElement,
  error: HTMLElement,
  commit: () => void,
  current: () => number | null | undefined,
): void {
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      resetTarget(input, error, current());
    }
  });
  input.addEventListener('blur', commit);
}

views.scribbles.addEventListener('submit', (event) => event.preventDefault());
views.project.addEventListener('submit', (event) => event.preventDefault());

fields.title.addEventListener('change', () => {
  if (state.kind !== 'scribbles' || !state.titleEditable) {
    return;
  }
  const title = fields.title.value.trim();
  const id = state.ids[0];
  if (title === '' || id === undefined) {
    fields.title.value = state.title;
    return;
  }
  if (title !== state.title) {
    committed.add(fields.title);
    post({ type: 'setTitle', projectKey: state.projectKey, id, title });
  }
});
fields.title.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.kind === 'scribbles') {
    fields.title.value = state.title;
  }
});

// Every keystroke goes to the extension, which writes after a pause in
// typing: nothing typed is lost when the webview goes away.
fields.synopsis.addEventListener('input', () => {
  grow(fields.synopsis);
  if (state.kind !== 'scribbles') {
    return;
  }
  synopsisEdited = true;
  post({
    type: 'draftSynopsis',
    projectKey: state.projectKey,
    ids: state.ids,
    value: fields.synopsis.value,
  });
});
fields.synopsis.addEventListener('blur', commitSynopsis);

/**
 * A select writes a choice only when it is made: a mouse choice or a pick
 * from the list a key opened at once, a keyboard choice on a closed select
 * on Enter or when the writer leaves the select with a changed value. On Windows and Linux every arrow key on a closed select
 * changes its value and fires `change`; writing each of those would write
 * every option on the way. Escape goes back to the current value.
 */
for (const [select, field] of [
  [fields.status, 'status'],
  [fields.label, 'label'],
  [fields.include, 'include'],
] as const) {
  const current = () =>
    state.kind === 'scribbles' ? (state[field].value ?? MIXED) : MIXED;
  const commit = () => {
    browsing.delete(select);
    const value = select.value;
    if (value === MIXED || value === current() || value === sent.get(select)) {
      return;
    }
    sent.set(select, value);
    // Draw the next state whatever it is: it shows what was applied.
    drawn.delete(select);
    setMeta(field, value === INHERIT_VALUE ? null : value);
  };
  select.addEventListener('pointerdown', () => {
    browsing.delete(select);
  });
  select.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      browsing.delete(select);
      select.value = current();
    } else if (opensList(event)) {
      // The writer picks in the list, as with the mouse: the pick fires
      // `change`, and the Enter that picks may never reach the select.
      browsing.delete(select);
    } else if (event.key !== 'Tab') {
      browsing.add(select);
    }
  });
  select.addEventListener('change', () => {
    if (!browsing.has(select)) {
      commit();
    }
  });
  select.addEventListener('blur', commit);
}

fields.newLabel.addEventListener('click', () => {
  if (state.kind === 'scribbles') {
    post({ type: 'newLabel', projectKey: state.projectKey, ids: state.ids });
  }
});

onTargetCommit(
  fields.target,
  fields.targetError,
  () => {
    if (state.kind !== 'scribbles') {
      return;
    }
    const value = readTarget(fields.target, fields.targetError);
    if (value !== undefined && value !== (state.target ?? null)) {
      committed.add(fields.target);
      setMeta('target', value);
    }
  },
  () => (state.kind === 'scribbles' ? state.target : undefined),
);

for (const [input, error, target] of [
  [fields.projectTarget, fields.projectTargetError, 'project'],
  [fields.sessionTarget, fields.sessionTargetError, 'session'],
] as const) {
  const current = () =>
    state.kind !== 'project'
      ? undefined
      : target === 'project'
        ? state.projectTarget
        : state.sessionTarget;
  onTargetCommit(
    input,
    error,
    () => {
      if (state.kind !== 'project') {
        return;
      }
      const value = readTarget(input, error);
      if (value !== undefined && value !== (current() ?? null)) {
        committed.add(input);
        post({
          type: 'setProjectTarget',
          projectKey: state.projectKey,
          target,
          value,
        });
      }
    },
    current,
  );
}

window.addEventListener('message', (event: MessageEvent<ExtensionMessage>) => {
  if (event.data.type === 'state') {
    render(event.data.state);
  }
});

post({ type: 'ready' });
