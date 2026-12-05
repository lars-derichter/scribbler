/**
 * The Inspector webview. Renders the state the extension pushes and sends
 * edits back; it keeps no state of its own beyond what is being typed.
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
} from '../extension/inspector/protocol';

declare function acquireVsCodeApi(): {
  postMessage(message: WebviewMessage): void;
};

const api = acquireVsCodeApi();
const MIXED = '\u0000mixed';
const SYNOPSIS_IDLE_MS = 600;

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
    <input id="target" type="number" min="1" step="1" inputmode="numeric" placeholder="No target">
  </div>
  <dl class="facts">
    <dt>Words</dt><dd id="words"></dd>
    <dt id="total-label">Including children</dt><dd id="total"></dd>
  </dl>
  <div id="progress" class="progress-field" hidden>
    <div class="progress" role="progressbar" aria-labelledby="progress-text" aria-valuemin="0" aria-valuemax="100"><div class="bar"></div></div>
    <div id="progress-text" class="note"></div>
  </div>
</form>

<form id="project" class="inspector" hidden novalidate>
  <h2 id="project-title"></h2>
  <dl class="facts">
    <dt>Words</dt><dd id="project-words"></dd>
    <dt id="session-label">Today</dt><dd id="session-words"></dd>
  </dl>
  <div class="field">
    <label for="project-target">Project target</label>
    <input id="project-target" type="number" min="1" step="1" inputmode="numeric" placeholder="No target" aria-describedby="project-progress-text">
    <div id="project-progress" class="progress-field" hidden>
      <div class="progress" role="progressbar" aria-labelledby="project-progress-text" aria-valuemin="0" aria-valuemax="100"><div class="bar"></div></div>
      <div id="project-progress-text" class="note"></div>
    </div>
  </div>
  <div class="field">
    <label for="session-target">Session target</label>
    <input id="session-target" type="number" min="1" step="1" inputmode="numeric" placeholder="No target" aria-describedby="session-progress-text">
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
  labelNote: byId<HTMLDivElement>('label-note'),
  include: byId<HTMLSelectElement>('include'),
  includeNote: byId<HTMLDivElement>('include-note'),
  target: byId<HTMLInputElement>('target'),
  words: byId<HTMLElement>('words'),
  totalLabel: byId<HTMLElement>('total-label'),
  total: byId<HTMLElement>('total'),
  progress: byId<HTMLDivElement>('progress'),
  projectTitle: byId<HTMLHeadingElement>('project-title'),
  projectWords: byId<HTMLElement>('project-words'),
  sessionLabel: byId<HTMLElement>('session-label'),
  sessionWords: byId<HTMLElement>('session-words'),
  projectTarget: byId<HTMLInputElement>('project-target'),
  projectProgress: byId<HTMLDivElement>('project-progress'),
  sessionTarget: byId<HTMLInputElement>('session-target'),
  sessionProgress: byId<HTMLDivElement>('session-progress'),
};

let state: InspectorState = { kind: 'empty', message: '' };

/** A synopsis edit waiting for the idle timer, with the scribbles it is for. */
let pendingSynopsis:
  | { projectKey: string; ids: string[]; value: string; timer: number }
  | undefined;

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
    flushSynopsis();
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

/** Sets an input's value unless the writer is typing in it. */
function setText(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
  keepTyping: boolean,
): void {
  if (keepTyping && document.activeElement === input) {
    return;
  }
  input.value = value;
}

function renderScribbles(next: ScribblesState, sameSelection: boolean): void {
  fields.warnings.replaceChildren(
    ...next.warnings.map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }),
  );
  fields.warnings.hidden = next.warnings.length === 0;

  setText(fields.title, next.title, sameSelection);
  fields.title.disabled = !next.titleEditable;
  fields.titleNote.hidden = next.titleEditable;

  const synopsisTyping = sameSelection && pendingSynopsis !== undefined;
  if (!synopsisTyping) {
    setText(fields.synopsis, next.synopsis ?? '', sameSelection);
  }
  fields.synopsis.placeholder = next.synopsis === null ? 'Mixed' : '';
  grow(fields.synopsis);

  renderSelect(fields.status, fields.statusNote, next.status);
  fields.statusIcon.className = `codicon codicon-${next.status.icon ?? 'blank'}`;
  renderSelect(fields.label, fields.labelNote, next.label);
  fields.labelSwatch.hidden = next.label.color === undefined;
  fields.labelSwatch.style.backgroundColor = next.label.color
    ? themeColor(next.label.color)
    : '';
  renderSelect(fields.include, fields.includeNote, next.include);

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
}

function renderSelect(
  select: HTMLSelectElement,
  note: HTMLElement,
  field: SelectField,
): void {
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
  fields.projectWords.textContent = next.words;
  fields.sessionWords.textContent = next.sessionWords ?? '';
  fields.sessionWords.hidden = next.sessionWords === undefined;
  fields.sessionLabel.hidden = next.sessionWords === undefined;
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

/** Sends a waiting synopsis edit now. */
function flushSynopsis(): void {
  if (!pendingSynopsis) {
    return;
  }
  const { projectKey, ids, value, timer } = pendingSynopsis;
  window.clearTimeout(timer);
  pendingSynopsis = undefined;
  post({ type: 'setMeta', projectKey, ids, field: 'synopsis', value });
}

/** A whole number above 0, `null` for empty, `undefined` when invalid. */
function readTarget(input: HTMLInputElement): number | null | undefined {
  const text = input.value.trim();
  if (text === '') {
    return null;
  }
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : undefined;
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
    post({ type: 'setTitle', projectKey: state.projectKey, id, title });
  }
});
fields.title.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.kind === 'scribbles') {
    fields.title.value = state.title;
  }
});

fields.synopsis.addEventListener('input', () => {
  grow(fields.synopsis);
  if (state.kind !== 'scribbles') {
    return;
  }
  if (pendingSynopsis) {
    window.clearTimeout(pendingSynopsis.timer);
  }
  pendingSynopsis = {
    projectKey: state.projectKey,
    ids: state.ids,
    value: fields.synopsis.value,
    timer: window.setTimeout(flushSynopsis, SYNOPSIS_IDLE_MS),
  };
});
fields.synopsis.addEventListener('blur', flushSynopsis);

for (const [select, field] of [
  [fields.status, 'status'],
  [fields.label, 'label'],
  [fields.include, 'include'],
] as const) {
  select.addEventListener('change', () => {
    if (select.value !== MIXED) {
      setMeta(field, select.value === INHERIT_VALUE ? null : select.value);
    }
  });
}

fields.target.addEventListener('change', () => {
  if (state.kind !== 'scribbles') {
    return;
  }
  const value = readTarget(fields.target);
  if (value === undefined) {
    fields.target.value =
      typeof state.target === 'number' ? String(state.target) : '';
    return;
  }
  if (value !== (state.target ?? null)) {
    setMeta('target', value);
  }
});

for (const [input, target] of [
  [fields.projectTarget, 'project'],
  [fields.sessionTarget, 'session'],
] as const) {
  input.addEventListener('change', () => {
    if (state.kind !== 'project') {
      return;
    }
    const current =
      target === 'project' ? state.projectTarget : state.sessionTarget;
    const value = readTarget(input);
    if (value === undefined) {
      input.value = current === undefined ? '' : String(current);
      return;
    }
    if (value !== (current ?? null)) {
      post({
        type: 'setProjectTarget',
        projectKey: state.projectKey,
        target,
        value,
      });
    }
  });
}

window.addEventListener('message', (event: MessageEvent<ExtensionMessage>) => {
  if (event.data.type === 'state') {
    render(event.data.state);
  }
});

post({ type: 'ready' });
