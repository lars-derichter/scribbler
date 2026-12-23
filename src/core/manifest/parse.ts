import { type Document, isScalar, LineCounter } from 'yaml';
import { writesDocx } from '../pandoc';
import { isPlainObject } from '../util';
import { convertYaml, parseYaml } from '../yamlText';
import {
  type CascadingMeta,
  CRITIC_EXPORTS,
  DEFAULT_GIT_SETTINGS,
  DEFAULT_LABEL_COLOR,
  DEFAULT_STATUS_ICON,
  DEFAULT_STATUSES,
  type ExportHeadings,
  type ExportPreset,
  type GitSettings,
  INTERVAL_MINUTES,
  WRAP_COLUMNS,
  type LabelDef,
  MANIFEST_VERSION,
  type Manifest,
  isReservedId,
  NO_LABEL,
  RESERVED_ID_PREFIX,
  type ProjectTargets,
  type ScribbleNode,
  type Section,
  type StatusDef,
  TITLE_MODES,
  type TitleMode,
  type TrashOrigin,
} from './types';

export interface ManifestError {
  message: string;
  /** 1-based line in the manifest, when known. */
  line?: number;
}

export type ParseResult =
  | { ok: true; manifest: Manifest; document: Document }
  | { ok: false; errors: ManifestError[] };

/** Top-level keys with a meaning; everything else lands in `extra`. */
export const KNOWN_KEYS = [
  'version',
  'title',
  'titleMode',
  'metadata',
  'defaults',
  'statuses',
  'labels',
  'sections',
  'exports',
  'targets',
  'inWordCount',
  'git',
  'wrap',
] as const;

type Path = readonly (string | number)[];

/** Maps a value's path in the manifest to source information. */
export interface SourceLocator {
  /** 1-based line of the value at `path`, or of its nearest existing parent. */
  line(path: Path): number | undefined;
  /** Original text of a plain scalar (keeps `0012` from becoming 12). */
  source(path: Path): string | undefined;
}

const NO_SOURCE: SourceLocator = {
  line: () => undefined,
  source: () => undefined,
};

/**
 * Parses and validates `scribbler.yaml`. Collects every problem it finds
 * instead of stopping at the first one. Missing optional keys get defaults;
 * unknown top-level keys are kept in `extra`.
 */
export function parseManifest(text: string): ParseResult {
  const lineCounter = new LineCounter();
  const document = parseYaml(text, { lineCounter });

  if (document.errors.length > 0) {
    return {
      ok: false,
      errors: document.errors.map((error) => ({
        message: `YAML syntax error: ${firstSentence(error.message)}`,
        line: error.linePos?.[0].line,
      })),
    };
  }

  const converted = convertYaml(document);
  if (!converted.ok) {
    return {
      ok: false,
      errors: [{ message: `YAML error: ${converted.message}` }],
    };
  }
  const locator = documentLocator(document, lineCounter);
  const { manifest, errors } = manifestFromValue(converted.value, locator);
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, manifest, document };
}

/**
 * Source information from a parsed document. Without a line counter, `line`
 * returns undefined; `source` still keeps `0012` from becoming 12.
 */
export function documentLocator(
  document: Document,
  lineCounter?: LineCounter,
): SourceLocator {
  return {
    line(path) {
      if (!lineCounter) {
        return undefined;
      }
      for (let depth = path.length; depth >= 0; depth--) {
        const node: unknown = document.getIn(path.slice(0, depth), true);
        const range = (node as { range?: [number, number, number] } | null)
          ?.range;
        if (range) {
          return lineCounter.linePos(range[0]).line;
        }
      }
      return undefined;
    },
    source(path) {
      const node = document.getIn(path, true);
      return isScalar(node) && typeof node.source === 'string'
        ? node.source
        : undefined;
    },
  };
}

/** Strips yaml's "at line X, column Y:" suffix and code excerpt. */
function firstSentence(message: string): string {
  const firstLine = message.split('\n')[0] ?? message;
  return firstLine.replace(/ at line \d+, column \d+:?$/, '');
}

/**
 * Validates and normalizes a plain JS value (as produced by `Document.toJS`)
 * into a manifest. Always returns a usable manifest; check `errors`.
 */
export function manifestFromValue(
  raw: unknown,
  locate: SourceLocator = NO_SOURCE,
): { manifest: Manifest; errors: ManifestError[] } {
  const reader = new Reader(locate);
  const manifest = reader.manifest(raw);
  return { manifest, errors: reader.errors };
}

class Reader {
  readonly errors: ManifestError[] = [];
  private readonly nodeIds = new Set<string>();
  private sectionIds = new Set<string>();

  constructor(private readonly locate: SourceLocator) {}

  manifest(raw: unknown): Manifest {
    const root = isPlainObject(raw) ? raw : {};
    if (raw === null || raw === undefined) {
      this.fail([], 'The manifest is empty');
    } else if (!isPlainObject(raw)) {
      this.fail([], 'The manifest must be a map of keys and values');
    }

    const statuses = this.statuses(root.statuses);
    const labels = this.labels(root.labels);
    const known = { statuses, labels };

    const extra: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(root)) {
      if (!(KNOWN_KEYS as readonly string[]).includes(key)) {
        extra[key] = value;
      }
    }

    const wrap = this.wrap(root.wrap);
    const inWordCount = this.inWordCount(root.inWordCount);
    return {
      version: this.version(root.version),
      title: this.title(root.title),
      titleMode: this.titleMode(root.titleMode),
      metadata: this.metadata(root.metadata),
      defaults: this.cascading(root.defaults, ['defaults'], 'defaults', known),
      statuses,
      labels,
      sections: this.sections(root.sections, known),
      exports: this.exports(root.exports),
      targets: this.targets(root.targets),
      ...(inWordCount === undefined ? {} : { inWordCount }),
      git: this.git(root.git),
      ...(wrap === undefined ? {} : { wrap }),
      extra,
    };
  }

  private fail(path: Path, message: string): void {
    const line = this.locate.line(path);
    this.errors.push(line === undefined ? { message } : { message, line });
  }

  /** Reads an id; plain numbers keep their source text (`0012`). */
  private id(value: unknown, path: Path): string | undefined {
    if (typeof value === 'string' && value.trim() !== '') {
      return value;
    }
    if (typeof value === 'number') {
      return this.locate.source(path) ?? String(value);
    }
    return undefined;
  }

  /** Reads display text; numbers (a title like 1984) become strings. */
  private text(value: unknown): string | undefined {
    if (typeof value === 'string') {
      return value;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
    return undefined;
  }

  private version(value: unknown): number {
    if (value === undefined) {
      return MANIFEST_VERSION;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      this.fail(['version'], 'version must be a whole number, such as 1');
      return MANIFEST_VERSION;
    }
    if (value > MANIFEST_VERSION) {
      this.fail(
        ['version'],
        `This manifest uses version ${value}, but this version of Scribbler ` +
          `reads version ${MANIFEST_VERSION}. Update the extension.`,
      );
    }
    return value;
  }

  private title(value: unknown): string {
    if (value === undefined || value === null) {
      return 'Untitled';
    }
    const title = this.text(value);
    if (title === undefined) {
      this.fail(['title'], 'title must be text');
      return 'Untitled';
    }
    return title;
  }

  private titleMode(value: unknown): TitleMode {
    if (value === undefined || value === null) {
      return 'heading';
    }
    if (TITLE_MODES.includes(value as TitleMode)) {
      return value as TitleMode;
    }
    this.fail(
      ['titleMode'],
      `Unknown titleMode '${show(value)}'; use heading or frontmatter`,
    );
    return 'heading';
  }

  private metadata(value: unknown): Record<string, unknown> {
    if (value === undefined || value === null) {
      return {};
    }
    if (!isPlainObject(value)) {
      this.fail(['metadata'], 'metadata must be a map of keys and values');
      return {};
    }
    return value;
  }

  private statuses(value: unknown): StatusDef[] {
    if (value === undefined || value === null) {
      return DEFAULT_STATUSES.map((status) => ({ ...status }));
    }
    const items = this.list(value, ['statuses'], 'statuses').flatMap(
      (item, index): StatusDef[] => {
        const path = ['statuses', index];
        const def = this.definition(item, path, 'status');
        if (!def) {
          return [];
        }
        const icon = this.optionalText(
          def.raw,
          'icon',
          path,
          `status '${def.id}'`,
        );
        return [
          { id: def.id, label: def.label, icon: icon ?? DEFAULT_STATUS_ICON },
        ];
      },
    );
    this.checkUnique(items, 'statuses', 'status');
    if (Array.isArray(value) && value.length === 0) {
      this.fail(['statuses'], 'statuses must list at least one status');
    }
    return items;
  }

  private labels(value: unknown): LabelDef[] {
    if (value === undefined || value === null) {
      return [];
    }
    const items = this.list(value, ['labels'], 'labels').flatMap(
      (item, index): LabelDef[] => {
        const path = ['labels', index];
        const def = this.definition(item, path, 'label');
        if (!def) {
          return [];
        }
        if (def.id === NO_LABEL) {
          this.fail(
            [...path, 'id'],
            `The label id '${NO_LABEL}' is reserved: label: ${NO_LABEL} means no label. Use another id`,
          );
          return [];
        }
        const color = this.optionalText(
          def.raw,
          'color',
          path,
          `label '${def.id}'`,
        );
        return [
          { id: def.id, label: def.label, color: color ?? DEFAULT_LABEL_COLOR },
        ];
      },
    );
    this.checkUnique(items, 'labels', 'label');
    return items;
  }

  /** Shared part of status and label definitions: `id` and `label`. */
  private definition(
    item: unknown,
    path: Path,
    what: string,
  ): { id: string; label: string; raw: Record<string, unknown> } | undefined {
    if (!isPlainObject(item)) {
      this.fail(path, `Each ${what} must be a map with an id`);
      return undefined;
    }
    const id = this.id(item.id, [...path, 'id']);
    if (id === undefined) {
      this.fail(path, `A ${what} has no id`);
      return undefined;
    }
    if (isReservedId(id)) {
      this.fail(
        [...path, 'id'],
        `The ${what} id '${id}' starts with ${RESERVED_ID_PREFIX}, which is reserved for Scribbler. Use another id`,
      );
      return undefined;
    }
    const label = this.optionalText(item, 'label', path, `${what} '${id}'`);
    return { id, label: label ?? id, raw: item };
  }

  private optionalText(
    item: Record<string, unknown>,
    key: string,
    path: Path,
    owner: string,
  ): string | undefined {
    const value = item[key];
    if (value === undefined || value === null) {
      return undefined;
    }
    const text = this.text(value);
    if (text === undefined) {
      this.fail([...path, key], `${key} of ${owner} must be text`);
    }
    return text;
  }

  private checkUnique(
    items: readonly { id: string }[],
    key: string,
    what: string,
  ): void {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      if (seen.has(item.id)) {
        this.fail([key, index], `Duplicate ${what} id '${item.id}'`);
      }
      seen.add(item.id);
    });
  }

  private list(value: unknown, path: Path, name: string): unknown[] {
    if (Array.isArray(value)) {
      return value;
    }
    this.fail(path, `${name} must be a list`);
    return [];
  }

  private cascading(
    value: unknown,
    path: Path,
    where: string,
    known: { statuses: StatusDef[]; labels: LabelDef[] },
  ): CascadingMeta {
    if (value === undefined || value === null) {
      return {};
    }
    if (!isPlainObject(value)) {
      this.fail(path, `${capitalize(where)} must be a map`);
      return {};
    }
    const meta: CascadingMeta = {};
    if (value.status !== undefined) {
      if (typeof value.status !== 'string') {
        this.fail([...path, 'status'], `status in ${where} must be text`);
      } else if (!known.statuses.some((s) => s.id === value.status)) {
        this.fail(
          [...path, 'status'],
          `Unknown status '${value.status}' in ${where}`,
        );
      } else {
        meta.status = value.status;
      }
    }
    if (value.label !== undefined) {
      if (typeof value.label !== 'string') {
        this.fail([...path, 'label'], `label in ${where} must be text`);
      } else if (
        value.label !== NO_LABEL &&
        !known.labels.some((l) => l.id === value.label)
      ) {
        this.fail(
          [...path, 'label'],
          `Unknown label '${value.label}' in ${where}`,
        );
      } else {
        meta.label = value.label;
      }
    }
    if (value.include !== undefined) {
      if (typeof value.include !== 'boolean') {
        this.fail(
          [...path, 'include'],
          `include in ${where} must be true or false`,
        );
      } else {
        meta.include = value.include;
      }
    }
    return meta;
  }

  private sections(
    value: unknown,
    known: { statuses: StatusDef[]; labels: LabelDef[] },
  ): Section[] {
    if (value === undefined || value === null) {
      this.fail([], 'The manifest has no sections');
      return [];
    }
    const raw = this.list(value, ['sections'], 'sections');

    // Section ids first, so node ids can be checked against them.
    this.sectionIds = new Set(
      raw.flatMap((item, index) =>
        isPlainObject(item)
          ? (this.id(item.id, ['sections', index, 'id']) ?? [])
          : [],
      ),
    );

    const seenIds = new Set<string>();
    const seenFolders = new Map<string, string>();
    let trashId: string | undefined;

    return raw.flatMap((item, index): Section[] => {
      const path = ['sections', index];
      if (!isPlainObject(item)) {
        this.fail(path, `Section ${index + 1} must be a map`);
        return [];
      }
      const id = this.id(item.id, [...path, 'id']);
      if (id === undefined) {
        this.fail(path, `Section ${index + 1} has no id`);
        return [];
      }
      if (seenIds.has(id)) {
        this.fail([...path, 'id'], `Duplicate section id '${id}'`);
      }
      seenIds.add(id);

      const title = this.optionalText(item, 'title', path, `section '${id}'`);
      const folder = this.folder(item.folder, path, id);
      if (folder !== undefined) {
        const other = seenFolders.get(folder.toLowerCase());
        if (other !== undefined) {
          this.fail(
            [...path, 'folder'],
            `Sections '${other}' and '${id}' use the same folder '${folder}'`,
          );
        }
        seenFolders.set(folder.toLowerCase(), id);
      }

      const section: Section = {
        id,
        title: title ?? id,
        folder: folder ?? '',
        children: [],
      };

      if (item.kind !== undefined && item.kind !== null) {
        if (item.kind !== 'trash') {
          this.fail(
            [...path, 'kind'],
            `Unknown kind '${show(item.kind)}' for section '${id}'; the only kind is trash`,
          );
        } else if (trashId !== undefined) {
          this.fail(
            [...path, 'kind'],
            `Sections '${trashId}' and '${id}' are both trash; only one trash section is allowed`,
          );
        } else {
          trashId = id;
          section.kind = 'trash';
        }
      }

      if (item.defaults !== undefined && item.defaults !== null) {
        section.defaults = this.cascading(
          item.defaults,
          [...path, 'defaults'],
          `defaults of section '${id}'`,
          known,
        );
      }

      const files = new Set<string>();
      section.children = this.nodes(
        item.children,
        [...path, 'children'],
        id,
        files,
      );
      return [section];
    });
  }

  private folder(value: unknown, path: Path, id: string): string | undefined {
    if (value === undefined || value === null || value === '') {
      this.fail(path, `Section '${id}' has no folder`);
      return undefined;
    }
    if (typeof value !== 'string') {
      this.fail([...path, 'folder'], `Folder of section '${id}' must be text`);
      return undefined;
    }
    // `./draft`, `draft/` and `draft//x` name the same folders as `draft`
    // and `draft/x`; normalize before comparing folders.
    const slashed = value.replace(/\\/g, '/');
    const segments = slashed
      .split('/')
      .filter((segment) => segment !== '' && segment !== '.');
    const folder = segments.join('/');
    if (
      folder === '' ||
      slashed.startsWith('/') ||
      /^[a-zA-Z]:/.test(slashed) ||
      segments.includes('..')
    ) {
      this.fail(
        [...path, 'folder'],
        `Section '${id}' has an invalid folder '${value}'; use a folder inside the project`,
      );
      return undefined;
    }
    // `.git`, `.vscode`: ordinary actions (rename, split) write into section
    // folders, and an untrusted manifest must not aim them there.
    if (segments.some((segment) => segment.startsWith('.'))) {
      this.fail(
        [...path, 'folder'],
        `Section '${id}' has an invalid folder '${value}'; a folder whose name starts with a dot is hidden, and Scribbler won't write there`,
      );
      return undefined;
    }
    return folder;
  }

  private nodes(
    value: unknown,
    path: Path,
    sectionId: string,
    files: Set<string>,
  ): ScribbleNode[] {
    if (value === undefined || value === null) {
      return [];
    }
    return this.list(value, path, `children in section '${sectionId}'`).flatMap(
      (item, index) =>
        this.node(item, [...path, index], sectionId, files) ?? [],
    );
  }

  private node(
    item: unknown,
    path: Path,
    sectionId: string,
    files: Set<string>,
  ): ScribbleNode | undefined {
    if (!isPlainObject(item)) {
      this.fail(
        path,
        `Expected a scribble with an id and a file in section '${sectionId}'`,
      );
      return undefined;
    }
    const id = this.id(item.id, [...path, 'id']);
    if (id === undefined) {
      this.fail(path, `A scribble in section '${sectionId}' has no id`);
      return undefined;
    }
    if (this.nodeIds.has(id)) {
      this.fail([...path, 'id'], `Duplicate node id '${id}'`);
    } else if (this.sectionIds.has(id)) {
      this.fail([...path, 'id'], `Node id '${id}' is also used by a section`);
    }
    this.nodeIds.add(id);

    const node: ScribbleNode = {
      id,
      file: this.file(item.file, path, id) ?? '',
    };
    if (node.file !== '') {
      const key = node.file.toLowerCase();
      if (files.has(key)) {
        this.fail(
          [...path, 'file'],
          `Duplicate file '${node.file}' in section '${sectionId}'`,
        );
      }
      files.add(key);
    }

    if (item.trashedFrom !== undefined && item.trashedFrom !== null) {
      const origin = this.trashOrigin(item.trashedFrom);
      if (origin) {
        node.trashedFrom = origin;
      } else {
        this.fail(
          [...path, 'trashedFrom'],
          `Scribble '${id}' has an invalid trashedFrom; expected { section, parent, index }`,
        );
      }
    }

    const children = this.nodes(
      item.children,
      [...path, 'children'],
      sectionId,
      files,
    );
    if (children.length > 0) {
      node.children = children;
    }
    return node;
  }

  private file(value: unknown, path: Path, id: string): string | undefined {
    if (value === undefined || value === null || value === '') {
      this.fail(path, `Scribble '${id}' has no file`);
      return undefined;
    }
    if (typeof value !== 'string') {
      this.fail([...path, 'file'], `File of scribble '${id}' must be text`);
      return undefined;
    }
    if (/[/\\]/.test(value) || value === '.' || value === '..') {
      this.fail(
        [...path, 'file'],
        `Scribble '${id}' has an invalid file name '${value}'; files live directly in the section folder`,
      );
      return undefined;
    }
    if (value.startsWith('.')) {
      this.fail(
        [...path, 'file'],
        `Scribble '${id}' has an invalid file name '${value}'; a file whose name starts with a dot is hidden, and Scribbler won't write there`,
      );
      return undefined;
    }
    return value;
  }

  private trashOrigin(value: unknown): TrashOrigin | undefined {
    if (!isPlainObject(value)) {
      return undefined;
    }
    const { section, parent = null, index } = value;
    if (
      typeof section !== 'string' ||
      (parent !== null && typeof parent !== 'string') ||
      typeof index !== 'number' ||
      !Number.isInteger(index) ||
      index < 0
    ) {
      return undefined;
    }
    return { section, parent, index };
  }

  private exports(value: unknown): ExportPreset[] {
    if (value === undefined || value === null) {
      return [];
    }
    const names = new Set<string>();
    return this.list(value, ['exports'], 'exports').flatMap(
      (item, index): ExportPreset[] => {
        const path = ['exports', index];
        if (!isPlainObject(item)) {
          this.fail(path, `Export preset ${index + 1} must be a map`);
          return [];
        }
        const name = this.text(item.name);
        if (name === undefined || name === '') {
          this.fail(path, `Export preset ${index + 1} has no name`);
          return [];
        }
        if (names.has(name)) {
          this.fail(
            [...path, 'name'],
            `Duplicate export preset name '${name}'`,
          );
        }
        names.add(name);

        const select = this.stringList(item.select);
        if (select === undefined) {
          this.fail(
            [...path, 'select'],
            `Export preset '${name}' needs a select list of section or scribble ids`,
          );
        }
        const output = this.text(item.output);
        if (output === undefined || output === '') {
          this.fail(path, `Export preset '${name}' has no output path`);
        }
        const preset: ExportPreset = {
          name,
          select: select ?? [],
          output: output ?? '',
        };

        if (item.headings !== undefined && item.headings !== null) {
          const headings = this.headings(item.headings);
          if (headings) {
            preset.headings = headings;
          } else {
            this.fail(
              [...path, 'headings'],
              `Export preset '${name}' has invalid headings; expected { baseLevel: 1-6, emit: { depth: true/false }, sectionTitles: true/false }`,
            );
          }
        }
        if (item.yamlHeader !== undefined && item.yamlHeader !== null) {
          if (typeof item.yamlHeader === 'boolean') {
            preset.yamlHeader = item.yamlHeader;
          } else {
            this.fail(
              [...path, 'yamlHeader'],
              `Export preset '${name}' has an invalid yamlHeader; expected true or false`,
            );
          }
        }
        if (item.links !== undefined && item.links !== null) {
          if (item.links === 'crossref' || item.links === 'text') {
            preset.links = item.links;
          } else {
            this.fail(
              [...path, 'links'],
              `Export preset '${name}' has an invalid links value; expected crossref or text`,
            );
          }
        }
        if (item.critic !== undefined && item.critic !== null) {
          const critic = CRITIC_EXPORTS.find((mode) => mode === item.critic);
          if (critic) {
            preset.critic = critic;
          } else {
            this.fail(
              [...path, 'critic'],
              `Export preset '${name}' has an invalid critic value; expected ${CRITIC_EXPORTS.join(', ')}`,
            );
          }
        }
        if (item.metadata !== undefined && item.metadata !== null) {
          if (isPlainObject(item.metadata)) {
            preset.metadata = item.metadata;
          } else {
            this.fail(
              [...path, 'metadata'],
              `Export preset '${name}' has invalid metadata; expected a map of keys and values`,
            );
          }
        }
        if (item.pandoc !== undefined && item.pandoc !== null) {
          const args = isPlainObject(item.pandoc)
            ? this.stringList(item.pandoc.args ?? [])
            : undefined;
          if (args) {
            preset.pandoc = { args };
          } else {
            this.fail(
              [...path, 'pandoc'],
              `Export preset '${name}' has invalid pandoc settings; expected { args: [...] }`,
            );
          }
        }
        if (
          preset.critic === 'word' &&
          !writesDocx(preset.pandoc?.args ?? [])
        ) {
          this.fail(
            [...path, 'critic'],
            `Export preset '${name}' has critic: word, which needs a pandoc step that writes a .docx file, such as pandoc: { args: [-o, exports/book.docx] }`,
          );
        }
        return [preset];
      },
    );
  }

  /** A list of strings; numbers are accepted and converted. */
  private stringList(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) {
      return undefined;
    }
    const items = value.map((item) => this.text(item));
    return items.every((item) => item !== undefined) ? items : undefined;
  }

  private headings(value: unknown): ExportHeadings | undefined {
    if (!isPlainObject(value)) {
      return undefined;
    }
    const headings: ExportHeadings = {};
    if (value.baseLevel !== undefined) {
      const level = value.baseLevel;
      if (
        typeof level !== 'number' ||
        !Number.isInteger(level) ||
        level < 1 ||
        level > 6
      ) {
        return undefined;
      }
      headings.baseLevel = level;
    }
    if (value.emit !== undefined) {
      if (!isPlainObject(value.emit)) {
        return undefined;
      }
      const emit: Record<number, boolean> = {};
      for (const [depth, flag] of Object.entries(value.emit)) {
        if (!/^[1-9]\d*$/.test(depth) || typeof flag !== 'boolean') {
          return undefined;
        }
        emit[Number(depth)] = flag;
      }
      headings.emit = emit;
    }
    if (value.sectionTitles !== undefined) {
      if (typeof value.sectionTitles !== 'boolean') {
        return undefined;
      }
      headings.sectionTitles = value.sectionTitles;
    }
    return headings;
  }

  private targets(value: unknown): ProjectTargets {
    if (value === undefined || value === null) {
      return {};
    }
    if (!isPlainObject(value)) {
      this.fail(
        ['targets'],
        'targets must be a map, such as { project: 80000 }',
      );
      return {};
    }
    const targets: ProjectTargets = {};
    for (const key of ['project', 'session'] as const) {
      const target = value[key];
      if (target === undefined || target === null) {
        continue;
      }
      if (
        typeof target === 'number' &&
        Number.isInteger(target) &&
        target > 0
      ) {
        targets[key] = target;
      } else {
        this.fail(
          ['targets', key],
          `targets ${key} must be a whole number of words above 0`,
        );
      }
    }
    return targets;
  }

  /** The counted section ids; unknown ids are kept and ignored when counting. */
  private inWordCount(value: unknown): string[] | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }
    const ids = this.stringList(value);
    if (ids === undefined) {
      this.fail(
        ['inWordCount'],
        'inWordCount must be a list of section ids, such as [draft]',
      );
    }
    return ids;
  }

  private wrap(value: unknown): number | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= WRAP_COLUMNS.min &&
      value <= WRAP_COLUMNS.max
    ) {
      return value;
    }
    this.fail(
      ['wrap'],
      `wrap must be a whole number of columns from ${WRAP_COLUMNS.min} to ${WRAP_COLUMNS.max}`,
    );
    return undefined;
  }

  private git(value: unknown): GitSettings {
    const git = { ...DEFAULT_GIT_SETTINGS };
    if (value === undefined || value === null) {
      return git;
    }
    if (!isPlainObject(value)) {
      this.fail(['git'], 'git must be a map');
      return git;
    }
    for (const key of ['autosave', 'pushOnSavePoint', 'pullOnOpen'] as const) {
      const flag = value[key];
      if (flag === undefined) {
        continue;
      }
      if (typeof flag === 'boolean') {
        git[key] = flag;
      } else {
        this.fail(['git', key], `git ${key} must be true or false`);
      }
    }
    const interval = value.intervalMinutes;
    if (interval !== undefined) {
      if (
        typeof interval === 'number' &&
        interval >= INTERVAL_MINUTES.min &&
        interval <= INTERVAL_MINUTES.max
      ) {
        git.intervalMinutes = interval;
      } else {
        this.fail(
          ['git', 'intervalMinutes'],
          `git intervalMinutes must be a number from ${INTERVAL_MINUTES.min} to ${INTERVAL_MINUTES.max} (a day)`,
        );
      }
    }
    return git;
  }
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A value as the user wrote it, for error messages. */
function show(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
