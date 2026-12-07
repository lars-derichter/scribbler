import { describe, expect, it } from 'vitest';
import { type Scalar, type YAMLMap } from 'yaml';
import {
  conversionMessage,
  convertYaml,
  parseYaml,
  stringifyYaml,
} from './yamlText';

const LONG =
  'This is a very long abstract that goes on and on and on past the eighty column limit for sure yes';

/** Parses, changes one key, prints. */
function touch(text: string, key = 'touched', value: unknown = true): string {
  const document = parseYaml(text);
  document.set(key, value);
  return stringifyYaml(document);
}

describe('stringifyYaml', () => {
  it.each([
    ['long plain line', `long: ${LONG}\n`],
    ['long quoted line', `q: "${LONG}"\n`],
    ['folded block', 'a: >\n  folded text\n  more\n'],
    ['folded block with comment', 'a: > # note\n  folded text\n  more\n'],
    ['literal block', 'b: |\n  lit\n   keep\n'],
    ['strip chomping', 'b: |-\n  lit\n  more\n'],
    [
      'nested blocks',
      'm:\n  b: >\n    one\n    two\n  l:\n    - |\n      x\n      y\n    - z\n',
    ],
    ['multi-line plain', 'p: plain\n  continued line\n'],
    ['multi-line quoted', 'p: "quoted\n  continued"\n'],
    ['number formats', 'hex: 0x1F\noct: 0o17\nf: 1.10\nid: 0012\nexp: 1e10\n'],
    ['other scalars', 'd: 2024-01-01\nflag: yes\nn: ~\nt: True\n'],
    ['anchors', 'a: &x hello\nb: *x\n'],
    ['tags', 'a: !!str 12\n'],
  ])('keeps a %s unchanged', (_, text) => {
    expect(touch(text)).toBe(`${text}touched: true\n`);
  });

  it('reprints a block scalar whose comment changed', () => {
    const document = parseYaml('a: > # old\n  x\n');
    (document.get('a', true) as Scalar).comment = ' new';
    expect(stringifyYaml(document)).toBe('a: > # new\n  x\n');
  });

  it('reprints a changed scalar', () => {
    const document = parseYaml('hex: 0x1F\na: >\n  x\n  y\n');
    document.set('hex', 32);
    document.set('a', 'new');
    expect(stringifyYaml(document)).toBe('hex: 0x20\na: >-\n  new\n');
  });

  it('never wraps new long values', () => {
    expect(touch('a: 1\n', 'long', LONG)).toBe(`a: 1\nlong: ${LONG}\n`);
  });

  it('reprints a block scalar that moves to another indentation', () => {
    const document = parseYaml('a: |\n  x\n  y\nb:\n  c: 1\n');
    const value = document.get('a', true);
    (document.get('b') as YAMLMap).set('nested', value);
    document.delete('a');
    expect(stringifyYaml(document)).toBe(
      'b:\n  c: 1\n  nested: |\n    x\n    y\n',
    );
  });

  it('reprints keep chomping instead of copying it', () => {
    const text = 'a: |+\n  x\n\nb: 1\n';
    expect(touch(text)).toBe(`${text}touched: true\n`);
  });

  it('reprints a multi-line scalar inside a flow collection', () => {
    const document = parseYaml('a: [one\n  two, three]\n');
    expect(stringifyYaml(document)).toBe('a: [one two, three]\n');
  });

  it('uses prettier flow spacing', () => {
    expect(touch('a: { x: 1 }\nb: [1, 2]\n')).toBe(
      'a: { x: 1 }\nb: [1, 2]\ntouched: true\n',
    );
  });
});

describe('convertYaml', () => {
  it('quotes the value of an alias without an anchor as written', () => {
    const converted = convertYaml(parseYaml('title: *Storm*\n'));
    expect(converted).toEqual({
      ok: false,
      message:
        'a value, \'*Storm*\', starts with *, which YAML reads as a reference to an anchor that does not exist. Put quotes around a value that starts with * or &, as in "*Storm*".',
    });
  });

  it('gives other conversion errors without the quoting hint', () => {
    expect(conversionMessage(new Error('Something else went wrong.'))).toBe(
      'Something else went wrong.',
    );
  });
});
