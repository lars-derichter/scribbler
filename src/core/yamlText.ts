/**
 * Parsing and printing YAML so that what the user did not change prints
 * exactly as they wrote it. The `yaml` package re-prints every scalar from its
 * value: `0012` becomes `12`, `0x1F` becomes `0x1f`, a `>` block is refolded
 * and long lines are wrapped. Documents parsed with `parseYaml` remember each
 * scalar's source text and print it verbatim while its value is unchanged.
 */
import {
  type Document,
  type DocumentOptions,
  isScalar,
  type ParseOptions,
  parseDocument,
  type Scalar,
  type ScalarTag,
  type SchemaOptions,
  type Tags,
  visit,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';

type ToString = (ctx?: object, ...rest: unknown[]) => string;
type StringifyContext = Parameters<NonNullable<ScalarTag['stringify']>>[1];

interface Original {
  value: unknown;
  type: Scalar['type'];
  comment: Scalar['comment'];
  text: string;
}

const originals = new WeakMap<Scalar, Original>();

/** `parseDocument` that remembers scalar source text for `stringifyYaml`. */
export function parseYaml(
  text: string,
  options: ParseOptions & DocumentOptions & SchemaOptions = {},
): Document.Parsed {
  const document = parseDocument(text, {
    ...options,
    customTags: verbatimTags,
  });
  visit(document, {
    Scalar: (_, node) => {
      if (node.range) {
        originals.set(node, {
          value: node.value,
          type: node.type,
          comment: node.comment,
          text: text.slice(node.range[0], node.range[1]),
        });
      }
    },
  });
  return document;
}

/**
 * Stringifies a YAML document. Unchanged scalars from `parseYaml` print as
 * written, new values are never wrapped, and flow spacing follows prettier:
 * `{ id: a, file: b.md }` for maps but `[a, b]` for lists.
 */
export function stringifyYaml(document: Document): string {
  visit(document, {
    Map: (_, node) => {
      setPadding(node, ' ');
    },
    Seq: (_, node) => {
      setPadding(node, '');
    },
  });
  return document.toString({ lineWidth: 0 });
}

/** The `yaml` package has one padding option for maps and lists alike. */
function setPadding(node: YAMLMap | YAMLSeq, padding: string): void {
  const original = Object.getPrototypeOf(node) as { toString: ToString };
  const patched: ToString = function (this: unknown, ctx, ...rest) {
    const padded = ctx && { ...ctx, flowCollectionPadding: padding };
    return original.toString.call(this, padded, ...rest);
  };
  Object.defineProperty(node, 'toString', {
    value: patched,
    configurable: true,
    writable: true,
  });
}

/** Wraps every scalar tag's printer with the verbatim check. */
function verbatimTags(tags: Tags): Tags {
  return tags.map((tag) => {
    if (typeof tag !== 'object' || !('stringify' in tag) || !tag.stringify) {
      return tag;
    }
    const print = tag.stringify;
    const wrapped: ScalarTag = {
      ...tag,
      stringify: (item, ctx, onComment, onChompKeep) =>
        verbatim(item, ctx, onComment) ??
        print(item, ctx, onComment, onChompKeep),
    };
    return wrapped;
  });
}

/** The scalar's source text, if it is unchanged and still valid here. */
function verbatim(
  item: Scalar,
  ctx: StringifyContext,
  onComment?: () => void,
): string | undefined {
  const original = isScalar(item) ? originals.get(item) : undefined;
  if (
    !original ||
    !Object.is(item.value, original.value) ||
    item.type !== original.type ||
    item.comment !== original.comment
  ) {
    return undefined;
  }
  const lines = original.text.split('\n');
  if (lines.length === 1) {
    return original.text;
  }
  if (ctx.inFlow) {
    return undefined;
  }
  const block = item.type === 'BLOCK_FOLDED' || item.type === 'BLOCK_LITERAL';
  // Keep chomping and explicit indentation depend on context; reprint those.
  if (block && /[+0-9]/.test((lines[0] ?? '').replace(/#.*/, ''))) {
    return undefined;
  }
  const text = block ? original.text.replace(/\n$/, '') : original.text;
  // A block header may carry the scalar's comment: `> # note`.
  const headerComment = block && /\s#/.test(lines[0] ?? '');
  const content = text
    .split('\n')
    .slice(1)
    .filter((line) => line.trim() !== '');
  const indents = content.map((line) => /^ */.exec(line)?.[0].length ?? 0);
  const fits = block
    ? indents[0] === ctx.indent.length &&
      indents.every((n) => n >= ctx.indent.length)
    : indents.every((n) => n > 0 && n >= ctx.indent.length);
  if (!fits) {
    return undefined;
  }
  if (headerComment) {
    onComment?.();
  }
  return text;
}

/** The plain value of a parsed document, or why it cannot be converted. */
export type Converted =
  { ok: true; value: unknown } | { ok: false; message: string };

/**
 * `document.toJS()` without the throw. The parser accepts an alias whose
 * anchor does not exist (`title: *Storm*`, an italic title written the
 * markdown way) and an alias bomb without reporting an error; the conversion
 * then throws. The message says what went wrong in the writer's terms, after
 * a lead-in such as "Invalid front matter: ".
 */
export function convertYaml(document: Document): Converted {
  try {
    return { ok: true, value: document.toJS() };
  } catch (error) {
    return { ok: false, message: conversionMessage(error) };
  }
}

const QUOTE_HINT =
  'Put quotes around a value that starts with * or &, as in "*Storm*".';

/** Why `toJS()` threw; the quoting hint only for errors about aliases. */
export function conversionMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const alias = /^Unresolved alias[^:]*:\s*(.*)$/.exec(text);
  if (alias) {
    // The parser names the alias without its `*`; the writer typed it.
    return `a value, '*${alias[1] ?? ''}', starts with *, which YAML reads as a reference to an anchor that does not exist. ${QUOTE_HINT}`;
  }
  if (/alias count/i.test(text)) {
    return `it repeats YAML references (values that start with *) too often to be read safely. ${QUOTE_HINT}`;
  }
  const firstLine = text.split('\n')[0] ?? text;
  return `${firstLine.replace(/\.$/, '')}.`;
}
