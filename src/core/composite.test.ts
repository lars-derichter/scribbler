import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type CompositeError,
  compositeBody,
  compositeMembers,
  describeCompositeError,
  isMarkerId,
  isMarkerLike,
  markerId,
  markerLine,
  parseComposite,
  planCompositeSave,
  restoreFile,
  segmentAt,
  boundaryMoves,
  sameIgnoringTrailingBreaks,
  ScrollWordCount,
  segmentRanges,
  serializeComposite,
} from './composite';
import { countWords } from './wordcount';

function fixture(name: string): string {
  return readFileSync(join(__dirname, '__fixtures__/composite', name), 'utf8');
}

const crlf = (text: string) => text.replace(/\n/g, '\r\n');
const BOM = '\uFEFF';

/** The golden project: four scribbles, their files and ids. */
const files = () => [
  { id: 'k3f9', title: 'Opening', file: fixture('opening.md') },
  { id: 'p2q8', title: 'The Storm', file: fixture('storm.md') },
  { id: 'e0e0', title: 'Empty', file: fixture('empty.md') },
  { id: 'a1b2', title: 'Aftermath', file: fixture('blank-end.md') },
];
const ids = files().map((file) => file.id);
const inputs = () =>
  files().map(({ id, title, file }) => ({
    id,
    title,
    text: compositeBody(file),
  }));

function serialized(): string {
  const result = serializeComposite(inputs());
  if (!result.ok) {
    throw new Error('not serialized');
  }
  return result.text;
}

function errorsOf(text: string, expected = ids, base?: Map<string, string>) {
  const result = parseComposite(text, expected, base);
  if (result.ok) {
    throw new Error('parsed without errors');
  }
  return result.errors;
}

function lineOf(text: string, needle: string): number {
  return text.split('\n').indexOf(needle);
}

describe('serializeComposite', () => {
  it('writes a marker line, the body and one line break per scribble (golden)', () => {
    expect(serializeComposite(inputs())).toEqual({
      ok: true,
      text: fixture('expected.md'),
    });
  });

  it('round-trips every body byte for byte', () => {
    const result = parseComposite(serialized(), ids);
    expect(result.ok && result.segments.map((s) => s.text)).toEqual(
      inputs().map((input) => input.text),
    );
  });

  it('round-trips bodies that are empty, lack a line break or end in blank lines', () => {
    const bodies = [
      '',
      'no break',
      'one\n',
      'blank\n\n\n',
      '\n',
      '\n\nlead',
      '',
    ];
    const segments = bodies.map((text, index) => ({
      id: `s${index}`,
      title: `S${index}`,
      text,
    }));
    const result = serializeComposite(segments);
    expect(result.ok).toBe(true);
    const parsed = parseComposite(
      result.ok ? result.text : '',
      segments.map((s) => s.id),
    );
    expect(parsed.ok && parsed.segments.map((s) => s.text)).toEqual(bodies);
  });

  it('shows CRLF and BOM files with LF and no BOM', () => {
    const [opening] = files();
    const body = compositeBody(BOM + crlf(opening?.file ?? ''));
    expect(body).toBe('# Opening\n\nThe harbour was quiet.\n');
    expect(compositeBody(`${BOM}# Title\r\n`)).toBe('# Title\n');
  });

  it('shows the same text it takes as the base, a byte order mark after front matter included', () => {
    const file = `---\ntitle: x\n---\n${BOM}body\n`;
    const body = compositeBody(file);
    expect(body).toBe('body\n');
    const shown = serializeComposite([
      { id: 'a', title: 'A', text: body },
      { id: 'b', title: 'B', text: 'b\n' },
    ]);
    if (!shown.ok) {
      throw new Error('not serialized');
    }
    const parsed = parseComposite(shown.text, ['a', 'b']);
    if (!parsed.ok) {
      throw new Error('not parsed');
    }
    const base = [
      { id: 'a', text: body },
      { id: 'b', text: 'b\n' },
    ];
    const plan = planCompositeSave(
      base,
      parsed.segments,
      new Map([
        ['a', compositeBody(file)],
        ['b', 'b\n'],
      ]),
    );
    expect(plan).toEqual({ ok: true, writes: [] });
  });

  it('is empty for no scribbles', () => {
    expect(serializeComposite([])).toEqual({ ok: true, text: '' });
    expect(parseComposite('', [])).toEqual({ ok: true, segments: [] });
  });

  it('refuses a body with a marker-like line, in a code fence too', () => {
    const result = serializeComposite([
      { id: 'a', title: 'A', text: 'Fine\n' },
      {
        id: 'b',
        title: 'The Storm',
        text: 'Text\n\n```\n  <!--scribble:zz -->\n```\n',
      },
    ]);
    expect(result).toEqual({
      ok: false,
      id: 'b',
      title: 'The Storm',
      line: 3,
      reason: 'markerInBody',
    });
  });

  it('refuses an id that cannot be written in a marker', () => {
    const result = serializeComposite([
      { id: 'chapter one', title: 'One', text: '' },
    ]);
    expect(result).toMatchObject({ ok: false, reason: 'badId', line: -1 });
    expect(isMarkerId('a--b')).toBe(false);
    expect(isMarkerId('k3f9')).toBe(true);
    expect(isMarkerId('ch-1')).toBe(true);
  });
});

describe('markers', () => {
  it('tells marker lines and marker-like lines apart', () => {
    expect(markerLine('k3f9')).toBe('<!-- scribble:k3f9 -->');
    expect(markerId('<!-- scribble:k3f9 -->')).toBe('k3f9');
    expect(markerId('<!-- scribble:k3f9 --> ')).toBeUndefined();
    expect(markerId('<!--scribble:k3f9-->')).toBeUndefined();
    expect(isMarkerLike('<!--scribble:k3f9-->')).toBe(true);
    expect(isMarkerLike('   <!-- Scribble')).toBe(true);
    expect(isMarkerLike('text <!-- scribble:k3f9 -->')).toBe(true);
    expect(isMarkerLike('<!-- note -->')).toBe(false);
    // The end of a marker counts for an id of the view only.
    expect(isMarkerLike('scribble:k3f9 -->', new Set(['k3f9']))).toBe(true);
    expect(isMarkerLike('scribble:k3f9-->', new Set(['k3f9']))).toBe(true);
    expect(isMarkerLike('scribble:k3f9 -->')).toBe(false);
    // Prose that mentions scribbles does not.
    expect(isMarkerLike('I wrote a scribble today.', new Set(['k3f9']))).toBe(
      false,
    );
    expect(isMarkerLike('Each scribble: one scene.', new Set(['k3f9']))).toBe(
      false,
    );
  });
});

describe('parseComposite', () => {
  it('parses an edited body, setext headings and code fences included', () => {
    const text = serialized().replace(
      'Rain hit the deck.',
      'Rain hit the deck.\n\nMore rain.',
    );
    const result = parseComposite(text, ids);
    expect(result.ok && result.segments[1]).toEqual({
      id: 'p2q8',
      line: lineOf(text, '<!-- scribble:p2q8 -->'),
      text: compositeBody(fixture('storm.md')).replace(
        'Rain hit the deck.',
        'Rain hit the deck.\n\nMore rain.',
      ),
    });
  });

  it('reads a composite saved with CRLF line endings', () => {
    const result = parseComposite(crlf(serialized()), ids);
    expect(result.ok && result.segments.map((s) => s.text)).toEqual(
      inputs().map((input) => input.text),
    );
  });

  it('reports a removed marker at the next marker, with a fix when the text is unchanged', () => {
    const base = new Map(inputs().map((input) => [input.id, input.text]));
    const text = serialized().replace('<!-- scribble:p2q8 -->\n', '');
    const errors = errorsOf(text, ids, base);
    expect(errors).toEqual([
      {
        kind: 'removed',
        id: 'p2q8',
        line: lineOf(text, '<!-- scribble:e0e0 -->'),
        fix: {
          line: lineOf(text, 'The Storm'),
          replace: false,
          text: '<!-- scribble:p2q8 -->',
        },
      },
    ]);
    const fixed = applyFix(text, errors[0]);
    expect(fixed).toBe(serialized());
  });

  it('gives a removed marker no fix when the text changed or is empty', () => {
    const base = new Map(inputs().map((input) => [input.id, input.text]));
    const edited = serialized()
      .replace('<!-- scribble:p2q8 -->\n', '')
      .replace('Rain hit', 'Hail hit');
    expect(errorsOf(edited, ids, base)[0]?.fix).toBeUndefined();
    const empty = serialized().replace('<!-- scribble:e0e0 -->\n', '');
    expect(errorsOf(empty, ids, base)).toEqual([
      {
        kind: 'removed',
        id: 'e0e0',
        line: lineOf(empty, '<!-- scribble:a1b2 -->'),
      },
    ]);
    expect(errorsOf(empty, ids)[0]?.fix).toBeUndefined();
  });

  it('reports and fixes a removed last marker at the end', () => {
    const base = new Map(inputs().map((input) => [input.id, input.text]));
    const text = serialized().replace('<!-- scribble:a1b2 -->\n', '');
    const errors = errorsOf(text, ids, base);
    expect(errors).toEqual([
      {
        kind: 'removed',
        id: 'a1b2',
        line: text.split('\n').length - 1,
        fix: {
          line: lineOf(text, '## Aftermath'),
          replace: false,
          text: '<!-- scribble:a1b2 -->',
        },
      },
    ]);
    expect(applyFix(text, errors[0])).toBe(serialized());
  });

  it('attributes the text of a removed first marker to it, not to nobody', () => {
    const base = new Map(inputs().map((input) => [input.id, input.text]));
    const text = serialized().replace('<!-- scribble:k3f9 -->\n', '');
    const errors = errorsOf(text, ids, base);
    expect(errors.map((e) => e.kind)).toEqual(['removed']);
    expect(applyFix(text, errors[0])).toBe(serialized());
  });

  it('reports every removed marker when all are gone', () => {
    const errors = errorsOf('Just text\n');
    expect(errors.map((e) => [e.kind, e.id, e.line])).toEqual(
      ids.map((id) => ['removed', id, 1]),
    );
  });

  it('reports a changed marker with a fix that restores it', () => {
    for (const broken of [
      '<!-- scribble:p2q8 --',
      '<!-- scribble:p2q -->',
      '<!-- scribble: -->',
      '<!--scribble:p2q8-->',
      '<!-- Scribble:p2q8 -->',
    ]) {
      const text = serialized().replace('<!-- scribble:p2q8 -->', broken);
      const errors = errorsOf(text);
      const line = lineOf(text, broken);
      expect(errors).toEqual([
        {
          kind: 'malformed',
          id: 'p2q8',
          line,
          fix: { line, replace: true, text: '<!-- scribble:p2q8 -->' },
        },
      ]);
      expect(applyFix(text, errors[0])).toBe(serialized());
    }
  });

  it('puts text joined onto a marker line on a line of its own, never dropping it', () => {
    const marker = '<!-- scribble:p2q8 -->';
    const first = serialized().split('\n')[lineOf(serialized(), marker) + 1];
    // Backspace at the start of the body joins its first line onto the marker.
    const joined = serialized().replace(`${marker}\n`, marker);
    const line = lineOf(joined, `${marker}${first}`);
    const errors = errorsOf(joined);
    expect(errors).toEqual([
      {
        kind: 'malformed',
        id: 'p2q8',
        line,
        joined: true,
        fix: { line, replace: true, text: `${marker}\n${first}` },
      },
    ]);
    expect(applyFix(joined, errors[0])).toBe(serialized());

    // Text typed after the marker goes below it, as typed.
    const typed = serialized().replace(marker, `${marker} Rain fell.`);
    const fixed = applyFix(typed, errorsOf(typed)[0]);
    expect(fixed).toBe(serialized().replace(marker, `${marker}\n Rain fell.`));
    const parsed = parseComposite(fixed, ids);
    expect(parsed.ok && parsed.segments[1]?.text).toMatch(/^ Rain fell\.\n/);
  });

  it('offers no fix for a damaged marker that shares its line with text', () => {
    const text = serialized().replace(
      '<!-- scribble:p2q8 -->',
      '<!-- scribble:p2q8 -- Rain fell.',
    );
    const [error] = errorsOf(text);
    expect(error).toMatchObject({
      kind: 'malformed',
      id: 'p2q8',
      joined: true,
    });
    expect(error?.fix).toBeUndefined();
  });

  it('reports what is left of a marker on its own line, never under the next marker', () => {
    const marker = '<!-- scribble:p2q8 -->';
    const base = new Map(inputs().map((input) => [input.id, input.text]));
    for (const remains of ['<!-- scrib -->', '<!-- -->']) {
      const text = serialized().replace(marker, remains);
      expect(errorsOf(text, ids, base)).toEqual([
        {
          kind: 'removed',
          id: 'p2q8',
          line: lineOf(text, remains),
          remains: true,
        },
      ]);
    }
    // Without the remains, Restore marker puts it back.
    const removed = serialized().replace(`${marker}\n`, '');
    expect(applyFix(removed, errorsOf(removed, ids, base)[0])).toBe(
      serialized(),
    );
  });

  it('restores a marker whose start was deleted, or with text before it', () => {
    const marker = '<!-- scribble:p2q8 -->';
    const cut = serialized().replace(marker, 'scribble:p2q8 -->');
    const [error] = errorsOf(cut);
    expect(error).toMatchObject({
      kind: 'malformed',
      id: 'p2q8',
      line: lineOf(cut, 'scribble:p2q8 -->'),
    });
    expect(applyFix(cut, error)).toBe(serialized());

    const joined = serialized().replace(`\n${marker}`, `\nHello${marker}`);
    const [after] = errorsOf(joined);
    expect(after).toMatchObject({
      kind: 'malformed',
      id: 'p2q8',
      joined: true,
    });
    const fixed = applyFix(joined, after);
    expect(fixed).toBe(
      serialized().replace(`\n${marker}`, `\nHello\n${marker}`),
    );
    const parsed = parseComposite(fixed, ids);
    expect(parsed.ok && parsed.segments[0]?.text).toMatch(/\nHello$/);
  });

  it('keeps a removed marker fix below a comment that ends the scribble above', () => {
    const shown = [
      { id: 'a', title: 'A', text: 'alpha\n<!-- note -->' },
      { id: 'b', title: 'B', text: '# B\n\nbeta\n' },
    ];
    const result = serializeComposite(shown);
    if (!result.ok) {
      throw new Error('not serialized');
    }
    const text = result.text.replace('<!-- scribble:b -->\n', '');
    const base = new Map(shown.map((input) => [input.id, input.text]));
    const [error] = errorsOf(text, ['a', 'b'], base);
    expect(error?.remains).toBeUndefined();
    expect(applyFix(text, error)).toBe(result.text);
  });

  it('shows prose that mentions scribbles', () => {
    expect(
      serializeComposite([
        { id: 'k3f9', title: 'A', text: 'I wrote a scribble: a scene.\n' },
      ]).ok,
    ).toBe(true);
  });

  it('restores a changed last marker', () => {
    const text = serialized().replace(
      '<!-- scribble:a1b2 -->',
      '<!-- scribble:a1b2',
    );
    const errors = errorsOf(text);
    expect(errors[0]).toMatchObject({ kind: 'malformed', id: 'a1b2' });
    expect(applyFix(text, errors[0])).toBe(serialized());
  });

  it('reports a marker-like line typed in a body, without a fix', () => {
    const text = serialized().replace(
      'Rain hit the deck.',
      'Rain hit the deck.\n<!-- scribble',
    );
    expect(errorsOf(text)).toEqual([
      { kind: 'malformed', line: lineOf(text, '<!-- scribble') },
    ]);
  });

  it('reports a typed marker of a scribble in the view as changed, without a fix', () => {
    const text = serialized().replace(
      'Rain hit the deck.',
      'Rain hit the deck.\n<!-- scribble:a1b2 --',
    );
    expect(errorsOf(text)).toEqual([
      {
        kind: 'malformed',
        id: 'a1b2',
        line: lineOf(text, '<!-- scribble:a1b2 --'),
      },
    ]);
  });

  it('reports a well-formed marker of another scribble as unknown', () => {
    const text = serialized().replace(
      'Rain hit the deck.',
      'Rain hit the deck.\n<!-- scribble:zzzz -->',
    );
    expect(errorsOf(text)).toEqual([
      { kind: 'unknown', line: lineOf(text, '<!-- scribble:zzzz -->') },
    ]);
  });

  it('reports a duplicated marker on the second one', () => {
    const text = serialized().replace(
      'Rain hit the deck.',
      'Rain hit the deck.\n<!-- scribble:k3f9 -->',
    );
    const lines = text.split('\n');
    expect(errorsOf(text)).toEqual([
      {
        kind: 'duplicated',
        id: 'k3f9',
        line: lines.lastIndexOf('<!-- scribble:k3f9 -->'),
      },
    ]);
  });

  it('reports a reordered marker where it turns up', () => {
    // Swap the first two segments.
    const text = serialized();
    const second = text.indexOf('<!-- scribble:p2q8 -->');
    const third = text.indexOf('<!-- scribble:e0e0 -->');
    const swapped =
      text.slice(second, third) + text.slice(0, second) + text.slice(third);
    expect(errorsOf(swapped)).toEqual([
      {
        kind: 'reordered',
        id: 'k3f9',
        line: lineOf(swapped, '<!-- scribble:k3f9 -->'),
      },
    ]);
  });

  it('reports text above the first marker', () => {
    expect(errorsOf(`A stray line\n${serialized()}`)).toEqual([
      { kind: 'textBeforeFirst', line: 0 },
    ]);
    expect(errorsOf('\n' + serialized())).toEqual([
      { kind: 'textBeforeFirst', line: 0 },
    ]);
    expect(errorsOf('Text', [])).toEqual([
      { kind: 'textBeforeFirst', line: 0 },
    ]);
  });

  it('sorts several errors by line', () => {
    const text = `Stray\n${serialized()
      .replace('<!-- scribble:a1b2 -->', '<!-- scribble:a1b2 --')
      .replace('Quiet again.', 'Quiet again.\n<!-- scribble:p2q8 -->')}`;
    const errors = errorsOf(text);
    expect(errors.map((e) => e.kind)).toEqual([
      'textBeforeFirst',
      'malformed',
      'duplicated',
    ]);
  });
});

describe('parseComposite on a long Scroll', () => {
  /** A Scroll of `n` scribbles; `damaged` breaks every marker. */
  function scroll(n: number, damaged = false) {
    const ids = Array.from({ length: n }, (_, index) => `s${index}`);
    const text = ids
      .map((id) => {
        const marker = damaged ? `<!-- scribble:${id} --` : markerLine(id);
        return `${marker}\nSome words of ${id}.\n`;
      })
      .join('');
    return { ids, text };
  }

  /** The fastest of a few runs after a warm-up, in milliseconds. */
  function fastest(n: number, damaged: boolean): number {
    const { ids, text } = scroll(n, damaged);
    parseComposite(text, ids);
    let best = Infinity;
    for (let run = 0; run < 7; run++) {
      const start = performance.now();
      parseComposite(text, ids);
      best = Math.min(best, performance.now() - start);
    }
    return best;
  }

  it('reads a few thousand scribbles back in order', () => {
    const { ids, text } = scroll(3000);
    const result = parseComposite(text, ids);
    expect(result.ok && result.segments.map((s) => s.id)).toEqual(ids);
  });

  // Sixteen times the scribbles take about sixteen times as long when the
  // work grows with the Scroll, and 256 times when it grows with its square.
  // The limit is their geometric middle, so noise on a shared runner would
  // have to skew the timing fourfold either way to change the outcome.
  it.each([
    ['intact', false],
    ['damaged', true],
  ])('takes linear time with %s markers', (_, damaged) => {
    const small = fastest(1000, damaged);
    const large = fastest(16000, damaged);
    expect(large / Math.max(small, 0.05)).toBeLessThan(64);
  });
});

function applyFix(text: string, error: CompositeError | undefined): string {
  const fix = error?.fix;
  if (!fix) {
    throw new Error('no fix');
  }
  const lines = text.split('\n');
  lines.splice(fix.line, fix.replace ? 1 : 0, fix.text);
  return lines.join('\n');
}

describe('planCompositeSave', () => {
  const base = [
    { id: 'a', text: 'A\n' },
    { id: 'b', text: 'B\n' },
  ];

  it('writes nothing for an unchanged segment, even when its file changed', () => {
    expect(
      planCompositeSave(base, base, new Map([['a', 'A changed\n']])),
    ).toEqual({ ok: true, writes: [] });
  });

  it('writes a changed segment whose file did not change', () => {
    expect(
      planCompositeSave(
        base,
        [
          { id: 'a', text: 'A\n' },
          { id: 'b', text: 'B2\n' },
        ],
        new Map([
          ['a', 'A elsewhere\n'],
          ['b', 'B\n'],
        ]),
      ),
    ).toEqual({ ok: true, writes: [{ id: 'b', text: 'B2\n' }] });
  });

  it('refuses a segment changed in the composite and on disk', () => {
    expect(
      planCompositeSave(
        base,
        [
          { id: 'a', text: 'A2\n' },
          { id: 'b', text: 'B2\n' },
        ],
        new Map([
          ['a', 'A on disk\n'],
          ['b', 'B\n'],
        ]),
      ),
    ).toEqual({ ok: false, conflicts: [{ id: 'a', reason: 'changed' }] });
  });

  it('writes nothing for a changed segment whose file already holds the change', () => {
    const plan = planCompositeSave(
      [{ id: 'a', text: 'old\n' }],
      [{ id: 'a', text: 'new\n' }],
      new Map([['a', 'new\n']]),
    );
    expect(plan).toEqual({ ok: true, writes: [] });
  });

  it('refuses a changed segment without a file', () => {
    expect(
      planCompositeSave(base, [{ id: 'a', text: 'A2\n' }], new Map()),
    ).toEqual({ ok: false, conflicts: [{ id: 'a', reason: 'missing' }] });
  });

  it('compares the file with what was written when a save adjusted it', () => {
    const adjusted = [{ id: 'a', text: 'A\n\n', disk: 'A\n' }];
    expect(
      planCompositeSave(
        adjusted,
        [{ id: 'a', text: 'A and more\n' }],
        new Map([['a', 'A\n']]),
      ),
    ).toEqual({ ok: true, writes: [{ id: 'a', text: 'A and more\n' }] });
  });

  it('throws on a segment that was not in the composite', () => {
    expect(() =>
      planCompositeSave(base, [{ id: 'z', text: '' }], new Map()),
    ).toThrow(/not in the composite/);
  });
});

describe('restoreFile', () => {
  const opening = fixture('opening.md');

  it('keeps the front matter and puts the new body after it', () => {
    expect(restoreFile(opening, '# Opening\n\nThe harbour was loud.\n')).toBe(
      opening.replace('quiet', 'loud'),
    );
  });

  it('keeps a byte order mark and CRLF line endings', () => {
    const file = BOM + crlf(opening);
    expect(restoreFile(file, '# Opening\n\nNew text.\n')).toBe(
      BOM + crlf(opening.replace('The harbour was quiet.', 'New text.')),
    );
  });

  it('keeps a CR-only file CR-only', () => {
    expect(restoreFile('# A\rText\r', '# A\nNew\n')).toBe('# A\rNew\r');
  });

  it('ends the body as it ends in the view, a typed line break included', () => {
    const storm = fixture('storm.md');
    expect(storm.endsWith('\n')).toBe(false);
    expect(restoreFile(storm, 'New end')).toBe('New end');
    expect(restoreFile(storm, 'New end\n')).toBe('New end\n');
    expect(restoreFile(storm, 'New end\n\n\n')).toBe('New end\n\n\n');
    expect(restoreFile(opening, '# Opening\n\nNo break')).toBe(
      opening.replace('The harbour was quiet.\n', 'No break'),
    );
    expect(restoreFile(opening, '')).toBe(
      opening.slice(0, opening.indexOf('# Opening')),
    );
  });

  it('writes the body as is when the file had none', () => {
    const empty = fixture('empty.md');
    expect(restoreFile(empty, 'Words')).toBe(`${empty}Words`);
    expect(restoreFile('', 'Words\n')).toBe('Words\n');
  });

  it('starts the body below front matter that ended the file without a line break', () => {
    const file = '---\ntitle: T\n---';
    expect(restoreFile(file, 'Hello\n')).toBe('---\ntitle: T\n---\nHello\n');
    expect(compositeBody(restoreFile(file, 'Hello'))).toBe('Hello');
    expect(restoreFile(crlf(file), 'Hello')).toBe(`${crlf(file)}\r\nHello`);
    expect(restoreFile(file, '')).toBe(file);
  });

  it('keeps unreadable front matter as it was', () => {
    const file = '---\nstatus: [oops\n---\nBody\n';
    expect(compositeBody(file)).toBe('Body\n');
    expect(restoreFile(file, 'New\n')).toBe('---\nstatus: [oops\n---\nNew\n');
  });

  it('keeps a body that opens with a fence from becoming front matter', () => {
    expect(restoreFile('# A\n', '---\ntitle: x\n---\nText\n')).toBe(
      '\n---\ntitle: x\n---\nText\n',
    );
    expect(restoreFile('# A\r\n', '---\nx\n---\n')).toBe(
      '\r\n---\r\nx\r\n---\r\n',
    );
  });

  it('round-trips the golden files unchanged', () => {
    for (const { file } of files()) {
      expect(restoreFile(file, compositeBody(file))).toBe(file);
      expect(restoreFile(BOM + crlf(file), compositeBody(file))).toBe(
        BOM + crlf(file),
      );
    }
  });
});

describe('boundaryMoves', () => {
  const base = [
    { id: 'a', text: '# A\n\nalpha one.\nalpha two.\n' },
    { id: 'b', text: '# B\n\nbeta\n' },
    { id: 'c', text: '# C\n' },
  ];
  const shown = () => {
    const result = serializeComposite(
      base.map((segment) => ({ ...segment, title: segment.id })),
    );
    if (!result.ok) {
      throw new Error('not serialized');
    }
    return result.text;
  };
  const parsed = (text: string) => {
    const result = parseComposite(text, ['a', 'b', 'c']);
    if (!result.ok) {
      throw new Error('not parsed');
    }
    return result.segments;
  };

  it('finds a marker moved up or down: text moved to the next scribble or back', () => {
    // Alt+Up twice on the marker of b.
    const up = shown().replace(
      'alpha two.\n\n<!-- scribble:b -->',
      '<!-- scribble:b -->\nalpha two.\n',
    );
    expect(boundaryMoves(base, parsed(up))).toEqual([{ from: 'a', to: 'b' }]);
    // Alt+Down on the marker of c.
    const down = shown().replace(
      '<!-- scribble:c -->\n# C',
      '# C\n<!-- scribble:c -->',
    );
    expect(boundaryMoves(base, parsed(down))).toEqual([{ from: 'c', to: 'b' }]);
  });

  it('finds nothing for ordinary edits', () => {
    expect(boundaryMoves(base, parsed(shown()))).toEqual([]);
    const edited = shown().replace('beta', 'beta, edited');
    expect(boundaryMoves(base, parsed(edited))).toEqual([]);
    const both = shown()
      .replace('alpha two.', 'alpha 2.')
      .replace('beta', 'beta, edited');
    expect(boundaryMoves(base, parsed(both))).toEqual([]);
  });
});

describe('sameIgnoringTrailingBreaks', () => {
  it('ignores only the line breaks that end a body', () => {
    const a = [
      { id: 'a', text: 'x\n' },
      { id: 'b', text: 'y' },
    ];
    expect(
      sameIgnoringTrailingBreaks(a, [
        { id: 'a', text: 'x' },
        { id: 'b', text: 'y\n\n' },
      ]),
    ).toBe(true);
    expect(sameIgnoringTrailingBreaks(a, [{ id: 'a', text: 'x' }])).toBe(false);
    expect(
      sameIgnoringTrailingBreaks(a, [
        { id: 'a', text: 'x\n' },
        { id: 'b', text: 'y\nz' },
      ]),
    ).toBe(false);
    expect(
      sameIgnoringTrailingBreaks(a, [
        { id: 'b', text: 'x\n' },
        { id: 'a', text: 'y' },
      ]),
    ).toBe(false);
  });
});

describe('segmentAt and segmentRanges', () => {
  const text = serialized();

  it('finds the segment and body line of a composite line', () => {
    const storm = lineOf(text, '<!-- scribble:p2q8 -->');
    expect(segmentAt(text, storm)).toEqual({
      id: 'p2q8',
      markerLine: storm,
      bodyLine: -1,
    });
    expect(segmentAt(text, storm + 4)).toEqual({
      id: 'p2q8',
      markerLine: storm,
      bodyLine: 3,
    });
    expect(segmentAt(text, 10_000)?.id).toBe('a1b2');
    expect(segmentAt(`Stray\n${text}`, 0)).toBeUndefined();
    expect(segmentAt(text, storm + 1, ids)?.id).toBe('p2q8');
    // A marker of a scribble not in the view is no segment's start.
    expect(segmentAt(text, storm + 1, ['k3f9'])).toBeUndefined();
  });

  it('counts a damaged marker that names a scribble, and is unsure elsewhere', () => {
    const storm = lineOf(text, '<!-- scribble:p2q8 -->');
    const base = new Map(inputs().map((input) => [input.id, input.text]));
    // A Backspace joined the first line of The Storm onto its marker.
    const joined = text.replace(
      '<!-- scribble:p2q8 -->\n',
      '<!-- scribble:p2q8 -->',
    );
    expect(segmentAt(joined, storm + 3, ids, base)).toEqual({
      id: 'p2q8',
      markerLine: storm,
      bodyLine: 2,
    });
    // A marker-like line that names nobody: not the scribble above it.
    const nameless = text.replace('<!-- scribble:p2q8 -->', '<!-- scribble');
    expect(segmentAt(nameless, storm + 3, ids, base)).toBeUndefined();
    expect(segmentAt(nameless, storm - 1, ids, base)?.id).toBe('k3f9');
    // A removed marker: the text below the one above may be either's.
    const removed = text.replace('<!-- scribble:p2q8 -->\n', '');
    expect(segmentAt(removed, storm + 2, ids, base)).toBeUndefined();
    expect(segmentAt(removed, storm + 2)?.id).toBe('k3f9');
    // Elsewhere the view is sure.
    expect(
      segmentAt(
        removed,
        lineOf(removed, '<!-- scribble:a1b2 -->') + 1,
        ids,
        base,
      )?.id,
    ).toBe('a1b2');
  });

  it('spans each segment from its marker to the line above the next', () => {
    const ranges = segmentRanges(text);
    expect(ranges.map((r) => r.id)).toEqual(ids);
    expect(ranges[0]).toEqual({
      id: 'k3f9',
      start: 0,
      end: lineOf(text, '<!-- scribble:p2q8 -->') - 1,
    });
    expect(ranges[3]?.end).toBe(text.split('\n').length - 2);
    expect(segmentRanges(text, new Set(['p2q8'])).map((r) => r.id)).toEqual([
      'p2q8',
    ]);
  });
});

describe('describeCompositeError', () => {
  const title = (id: string) => (id === 'p2q8' ? 'The Storm' : id);

  it('says what happened and how to save', () => {
    const say = (error: CompositeError) => describeCompositeError(error, title);
    expect(say({ kind: 'malformed', line: 3, id: 'p2q8' })).toBe(
      "The marker for 'The Storm' was changed. Restore it to save this view.",
    );
    expect(say({ kind: 'malformed', line: 3, id: 'p2q8', joined: true })).toBe(
      "Text was joined onto the marker line for 'The Storm'. Put the text on a line of its own to save this view.",
    );
    expect(say({ kind: 'removed', line: 3, id: 'p2q8' })).toBe(
      "The marker for 'The Storm' was removed. Restore it to save this view.",
    );
    expect(say({ kind: 'malformed', line: 3 })).toMatch(
      /looks like a Scroll marker/,
    );
    expect(say({ kind: 'duplicated', line: 3, id: 'p2q8' })).toMatch(
      /appears twice/,
    );
    expect(say({ kind: 'reordered', line: 3, id: 'p2q8' })).toMatch(
      /was moved/,
    );
    expect(say({ kind: 'unknown', line: 3 })).toMatch(/not in this view/);
    expect(say({ kind: 'textBeforeFirst', line: 0 })).toMatch(
      /above the first marker/,
    );
    expect(say({ kind: 'removed', line: 3 })).toMatch(/a scribble/);
    expect(say({ kind: 'removed', line: 3, id: 'p2q8', remains: true })).toBe(
      "The marker for 'The Storm' was removed, and this line looks like what is left of it. Remove this line and restore the marker, or revert, to save this view.",
    );
  });
});

describe('compositeMembers', () => {
  const sections = [
    {
      id: 'draft',
      title: 'Draft',
      folder: 'draft',
      defaults: {},
      children: [
        {
          id: 'one',
          file: 'one.md',
          children: [{ id: 'scene', file: 'scene.md' }],
        },
        { id: 'two', file: 'two.md' },
      ],
    },
    {
      id: 'trash',
      title: 'Trash',
      folder: 'trash',
      kind: 'trash' as const,
      defaults: {},
      children: [{ id: 'old', file: 'old.md' }],
    },
  ];

  it('takes subtrees in outline order, once each, without the Trash', () => {
    expect(compositeMembers(sections, ['two', 'one'])).toEqual({
      ids: ['one', 'scene', 'two'],
      unknown: [],
    });
    expect(compositeMembers(sections, ['scene', 'draft'])).toEqual({
      ids: ['one', 'scene', 'two'],
      unknown: [],
    });
    expect(compositeMembers(sections, ['trash', 'old', 'gone'])).toEqual({
      ids: [],
      unknown: ['gone'],
    });
  });
});

describe('ScrollWordCount', () => {
  const chapter = readFileSync(
    join(
      __dirname,
      '..',
      '..',
      'test',
      'e2e',
      'goldens',
      'composite-chapter.md',
    ),
    'utf8',
  );

  it('counts a Scroll as its scribbles, the markers left out', () => {
    expect(new ScrollWordCount().words(chapter)).toBe(countWords(chapter));
  });

  it('counts again only the scribbles whose text changed', () => {
    const counted: string[] = [];
    const scroll = new ScrollWordCount((text) => {
      counted.push(text);
      return countWords(text);
    });
    const before = scroll.words(chapter);
    const segments = counted.length;
    counted.length = 0;
    const edited = chapter.replace('rocked', 'rocked hard');
    expect(scroll.words(edited)).toBe(before + 1);
    expect(counted).toHaveLength(1);
    expect(counted[0]).toContain('rocked hard');
    expect(segments).toBeGreaterThan(2);
    counted.length = 0;
    expect(scroll.words(edited)).toBe(before + 1);
    expect(counted).toEqual([]);
  });
});
