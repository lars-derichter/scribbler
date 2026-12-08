// @vitest-environment happy-dom
/**
 * The real Inspector webview code in a DOM: what keyboard, pointer and
 * focus do to the selects, and what the webview sends for it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ScribblesState,
  SelectField,
  WebviewMessage,
} from '../core/inspectorProtocol';

let posted: WebviewMessage[] = [];

/** The messages sent since the last `sent()`, `ready` left out. */
function sent(): WebviewMessage[] {
  const messages = posted.filter((message) => message.type !== 'ready');
  posted = [];
  return messages;
}

function select(
  value: string | null,
  options: [string, string][],
): SelectField {
  return {
    value,
    options: options.map(([v, label]) => ({ value: v, label })),
  };
}

function scribbles(overrides: Partial<ScribblesState> = {}): ScribblesState {
  return {
    kind: 'scribbles',
    projectKey: 'p',
    ids: ['a'],
    title: 'Scene 1',
    titleEditable: true,
    synopsis: '',
    status: select('todo', [
      ['', 'Inherit'],
      ['todo', 'To do'],
      ['draft', 'Draft'],
      ['final', 'Final'],
    ]),
    label: select('', [
      ['', 'Inherit'],
      ['none', 'No label'],
    ]),
    include: select('', [
      ['', 'Inherit'],
      ['include', 'Include'],
      ['exclude', 'Exclude'],
    ]),
    target: undefined,
    words: '10',
    warnings: [],
    ...overrides,
  };
}

function push(state: ScribblesState): void {
  window.dispatchEvent(
    new MessageEvent('message', { data: { type: 'state', state } }),
  );
}

/** Loads a fresh copy of the webview script and shows `state`. */
async function load(state: ScribblesState): Promise<void> {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
  posted = [];
  Object.assign(globalThis, {
    acquireVsCodeApi: () => ({
      postMessage: (message: WebviewMessage) => posted.push(message),
    }),
  });
  await import('./inspector');
  push(state);
  sent();
}

const status = () => document.getElementById('status') as HTMLSelectElement;

describe('Linked from', () => {
  const list = () => document.getElementById('backlinks') as HTMLElement;

  it('lists the linking scribbles and opens one on a click', async () => {
    await load(
      scribbles({
        linkedFrom: [
          { id: 'b', title: 'The Storm', place: 'Draft › Opening' },
          { id: 'c', title: '<b>Notes</b>', place: '' },
        ],
      }),
    );
    expect(list().hidden).toBe(false);
    const buttons = [...list().querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent)).toEqual([
      'The Storm',
      '<b>Notes</b>',
    ]);
    expect(list().querySelector('li')?.textContent).toBe(
      'The Storm Draft › Opening',
    );
    expect(document.getElementById('backlinks-none')?.hidden).toBe(true);
    buttons[1]?.click();
    expect(sent()).toEqual([
      { type: 'openScribble', projectKey: 'p', id: 'c' },
    ]);
  });

  it('says so when nothing links here, and hides for several', async () => {
    await load(scribbles({ linkedFrom: [] }));
    expect(list().hidden).toBe(false);
    expect(document.getElementById('backlinks-none')?.hidden).toBe(false);
    push(scribbles({ ids: ['a', 'b'], title: '2 scribbles' }));
    expect(list().hidden).toBe(true);
  });
});

function key(target: HTMLElement, name: string): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true }),
  );
}

/**
 * A choice from the list a key opened: Chromium picks it in its own popup,
 * then fires input and change on the select. Whether the Enter that picks
 * it reaches the select as well is not certain: `enter` sends it after.
 */
function pickFromList(
  target: HTMLSelectElement,
  opener: KeyboardEventInit,
  value: string,
  enter: boolean,
): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { ...opener, bubbles: true }),
  );
  target.value = value;
  target.dispatchEvent(new Event('input', { bubbles: true }));
  target.dispatchEvent(new Event('change', { bubbles: true }));
  if (enter) {
    key(target, 'Enter');
  }
}

/** What a closed select does on an arrow key in Windows and Linux. */
function arrowTo(target: HTMLSelectElement, value: string): void {
  key(target, 'ArrowDown');
  target.value = value;
  target.dispatchEvent(new Event('change', { bubbles: true }));
}

/** A choice with the mouse: press, pick, change. */
function pick(target: HTMLSelectElement, value: string): void {
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  target.value = value;
  target.dispatchEvent(new Event('input', { bubbles: true }));
  target.dispatchEvent(new Event('change', { bubbles: true }));
}

const setStatus = (ids: string[], value: string | null): WebviewMessage => ({
  type: 'setMeta',
  projectKey: 'p',
  ids,
  field: 'status',
  value,
});

describe('Inspector selects', () => {
  beforeEach(async () => {
    await load(scribbles());
  });

  it('write nothing while arrow keys move through a closed select', () => {
    status().focus();
    arrowTo(status(), 'draft');
    arrowTo(status(), 'final');
    expect(sent()).toEqual([]);
  });

  it('write the choice on Enter', () => {
    status().focus();
    arrowTo(status(), 'draft');
    arrowTo(status(), 'final');
    key(status(), 'Enter');
    expect(sent()).toEqual([setStatus(['a'], 'final')]);
  });

  it('write the choice when the focus leaves with a changed value', () => {
    status().focus();
    arrowTo(status(), 'draft');
    status().blur();
    expect(sent()).toEqual([setStatus(['a'], 'draft')]);
  });

  it('write nothing when the focus leaves with the value unchanged', () => {
    status().focus();
    arrowTo(status(), 'draft');
    arrowTo(status(), 'todo');
    status().blur();
    expect(sent()).toEqual([]);
  });

  it('go back to the current value on Escape', () => {
    status().focus();
    arrowTo(status(), 'final');
    key(status(), 'Escape');
    expect(status().value).toBe('todo');
    status().blur();
    expect(sent()).toEqual([]);
  });

  it('write a mouse choice right away, once', () => {
    status().focus();
    pick(status(), 'draft');
    expect(sent()).toEqual([setStatus(['a'], 'draft')]);
    status().blur();
    expect(sent()).toEqual([]);
  });

  it('write a mouse choice after keyboard browsing', () => {
    status().focus();
    arrowTo(status(), 'final');
    pick(status(), 'draft');
    expect(sent()).toEqual([setStatus(['a'], 'draft')]);
  });

  for (const [opener, init] of [
    ['Space', { key: ' ' }],
    ['Alt+Down', { key: 'ArrowDown', altKey: true }],
    ['Alt+Up', { key: 'ArrowUp', altKey: true }],
    ['F4', { key: 'F4' }],
  ] as const) {
    for (const enter of [false, true]) {
      it(`write a choice picked from a list opened with ${opener} right away, once${enter ? ', Enter seen' : ''}`, () => {
        status().focus();
        pickFromList(status(), init, 'draft', enter);
        expect(sent()).toEqual([setStatus(['a'], 'draft')]);
        status().blur();
        expect(sent()).toEqual([]);
      });
    }
  }

  it('send Inherit as null', () => {
    pick(status(), '');
    expect(sent()).toEqual([setStatus(['a'], null)]);
  });

  it('apply a choice to every selected scribble', async () => {
    await load(
      scribbles({
        ids: ['a', 'b', 'c'],
        title: '3 scribbles',
        titleEditable: false,
        status: { ...scribbles().status, value: null },
      }),
    );
    expect(status().value).toBe('\u0000mixed');
    status().focus();
    arrowTo(status(), 'draft');
    expect(sent()).toEqual([]);
    key(status(), 'Enter');
    expect(sent()).toEqual([setStatus(['a', 'b', 'c'], 'draft')]);
  });

  it('take the next state as the value after a write', () => {
    pick(status(), 'draft');
    sent();
    push(scribbles({ status: { ...scribbles().status, value: 'draft' } }));
    expect(status().value).toBe('draft');
    status().focus();
    status().blur();
    expect(sent()).toEqual([]);
  });

  it('drop a keyboard choice when the selection changes', () => {
    status().focus();
    arrowTo(status(), 'final');
    // Another scribble with the same status: the select looks the same.
    push(scribbles({ ids: ['b'] }));
    expect(status().value).toBe('todo');
    status().blur();
    expect(sent()).toEqual([]);
    // Not browsing any more: a change without a key is a choice.
    status().value = 'draft';
    status().dispatchEvent(new Event('change', { bubbles: true }));
    expect(sent()).toEqual([setStatus(['b'], 'draft')]);
  });

  it('are off, with every other control, when nothing may change', async () => {
    await load(
      scribbles({
        ids: ['a'],
        title: '1 of 2 scribbles',
        titleEditable: false,
        disabled: 'The selection spans 2 projects.',
        warnings: ['1 of the 2 selected scribbles is left out.'],
      }),
    );
    for (const id of [
      'title',
      'synopsis',
      'status',
      'label',
      'new-label',
      'include',
      'target',
    ]) {
      expect(
        (document.getElementById(id) as HTMLInputElement).disabled,
        id,
      ).toBe(true);
    }
    expect(
      [...document.querySelectorAll('#warnings li')].map(
        (item) => item.textContent,
      ),
    ).toEqual([
      'The selection spans 2 projects.',
      '1 of the 2 selected scribbles is left out.',
    ]);
    push(scribbles());
    expect(status().disabled).toBe(false);
  });
});

describe('Inspector selects on macOS', () => {
  beforeEach(async () => {
    // Arrow keys open a closed select's list there, as Space does.
    Object.defineProperty(navigator, 'platform', {
      value: 'MacIntel',
      configurable: true,
    });
    await load(scribbles());
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'platform');
  });

  it('write a choice picked from a list opened with an arrow key', () => {
    status().focus();
    pickFromList(status(), { key: 'ArrowDown' }, 'final', false);
    expect(sent()).toEqual([setStatus(['a'], 'final')]);
  });
});
