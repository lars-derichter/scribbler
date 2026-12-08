/**
 * Checks messages from the Inspector webview before the extension acts on
 * them. The webview runs untrusted content in principle (a bug, or script
 * injected through a crafted value), so nothing it sends is trusted: every
 * field is checked against a whitelist and the project's own lists.
 */
import {
  INHERIT_VALUE,
  type MetaField,
  type WebviewMessage,
} from './inspectorProtocol';
import { NO_LABEL } from './manifest/types';
import { isPlainObject } from './util';

/** The ids a project knows, to check status and label values against. */
export interface KnownIds {
  statuses: readonly string[];
  labels: readonly string[];
  /** Whether the project has a scribble with this id. */
  hasScribble: (id: string) => boolean;
}

export type ParsedMessage =
  { ok: true; message: WebviewMessage } | { ok: false; reason: string };

const META_FIELDS: readonly MetaField[] = [
  'status',
  'label',
  'include',
  'synopsis',
  'target',
];

/**
 * The message, rebuilt from its checked fields only, or why it is refused.
 * `known` gives the ids of a project by key; undefined for no such project.
 * Inherit is `null` (or `INHERIT_VALUE`) for every select; targets are
 * positive safe integers or `null` for none.
 */
export function parseWebviewMessage(
  raw: unknown,
  known: (projectKey: string) => KnownIds | undefined,
): ParsedMessage {
  if (!isPlainObject(raw)) {
    return refuse('not an object');
  }
  const { type } = raw;
  if (type === 'ready') {
    return { ok: true, message: { type } };
  }
  if (
    type !== 'setTitle' &&
    type !== 'openScribble' &&
    type !== 'setMeta' &&
    type !== 'draftSynopsis' &&
    type !== 'newLabel' &&
    type !== 'setProjectTarget'
  ) {
    return refuse(`unknown type ${describe(type)}`);
  }
  const { projectKey } = raw;
  if (!isText(projectKey)) {
    return refuse(`${type}: projectKey must be text`);
  }
  const ids = known(projectKey);
  if (!ids) {
    return refuse(`${type}: no open project ${describe(projectKey)}`);
  }

  switch (type) {
    case 'setTitle': {
      const { id, title } = raw;
      if (!isText(id) || typeof title !== 'string') {
        return refuse('setTitle: id and title must be text');
      }
      return { ok: true, message: { type, projectKey, id, title } };
    }
    case 'openScribble': {
      const { id } = raw;
      if (!isText(id)) {
        return refuse('openScribble: id must be text');
      }
      if (!ids.hasScribble(id)) {
        return refuse(`openScribble: no scribble ${describe(id)}`);
      }
      return { ok: true, message: { type, projectKey, id } };
    }
    case 'draftSynopsis': {
      const { ids: targets, value } = raw;
      if (!isIdList(targets)) {
        return refuse('draftSynopsis: ids must be a list of scribble ids');
      }
      if (typeof value !== 'string') {
        return refuse('draftSynopsis: value must be text');
      }
      return {
        ok: true,
        message: { type, projectKey, ids: [...targets], value },
      };
    }
    case 'newLabel': {
      const { ids: targets } = raw;
      if (!isIdList(targets)) {
        return refuse('newLabel: ids must be a list of scribble ids');
      }
      return { ok: true, message: { type, projectKey, ids: [...targets] } };
    }
    case 'setMeta': {
      const { ids: targets, field, value } = raw;
      if (!isIdList(targets)) {
        return refuse('setMeta: ids must be a list of scribble ids');
      }
      if (!META_FIELDS.includes(field as MetaField)) {
        return refuse(`setMeta: unknown field ${describe(field)}`);
      }
      const checked = metaValue(field as MetaField, value, ids);
      if (checked === undefined) {
        return refuse(`setMeta: invalid ${String(field)} ${describe(value)}`);
      }
      return {
        ok: true,
        message: {
          type,
          projectKey,
          ids: [...targets],
          field: field as MetaField,
          value: checked,
        },
      };
    }
    case 'setProjectTarget': {
      const { target, value } = raw;
      if (target !== 'project' && target !== 'session') {
        return refuse(`setProjectTarget: unknown target ${describe(target)}`);
      }
      if (value !== null && !isWordTarget(value)) {
        return refuse(`setProjectTarget: invalid value ${describe(value)}`);
      }
      return { ok: true, message: { type, projectKey, target, value } };
    }
  }
}

/** The checked value for a field, `null` for inherit or none; undefined when invalid. */
function metaValue(
  field: MetaField,
  value: unknown,
  known: KnownIds,
): string | number | null | undefined {
  if (field === 'target') {
    return value === null || isWordTarget(value) ? value : undefined;
  }
  if (field === 'synopsis') {
    return value === null || typeof value === 'string' ? value : undefined;
  }
  if (value === null || value === INHERIT_VALUE) {
    return null;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const allowed =
    field === 'status'
      ? known.statuses
      : field === 'label'
        ? [NO_LABEL, ...known.labels]
        : ['include', 'exclude'];
  return allowed.includes(value) ? value : undefined;
}

function isIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(isText);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isWordTarget(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function refuse(reason: string): ParsedMessage {
  return { ok: false, reason };
}

/** A short, safe rendering of a value for the log. */
function describe(value: unknown): string {
  const text =
    typeof value === 'string' ? JSON.stringify(value) : String(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}
