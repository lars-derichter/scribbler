import { type Document, visit, type YAMLMap, type YAMLSeq } from 'yaml';

type ToString = (ctx?: object, ...rest: unknown[]) => string;

/**
 * Stringifies a YAML document with the flow spacing prettier uses:
 * `{ id: a, file: b.md }` for maps but `[a, b]` for lists. The `yaml` package
 * has one padding option for both, so each collection gets its own setting.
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
  return document.toString();
}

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
