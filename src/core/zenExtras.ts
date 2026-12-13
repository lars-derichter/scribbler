/**
 * What Zen mode changes in a project's settings on top of VS Code's own Zen
 * settings, and how it puts them back. Entering remembers the value it
 * replaced; leaving restores it, but only while the setting still holds
 * Zen's value, so a change the writer made in the meantime stays. With a
 * `member`, the setting is an object (`workbench.colorCustomizations`) and
 * Zen changes that one key in it, keeping the others.
 */

/** A remembered value: `prev` is absent when the project didn't set one. */
export interface Remembered {
  prev?: unknown;
}

/**
 * What to write on entering Zen, given the project's `current` value, and
 * what to remember; undefined when it already holds `value`.
 */
export function enterZen(
  current: unknown,
  value: unknown,
  member?: string,
): { next: unknown; remember: Remembered } | undefined {
  const part = member === undefined ? current : memberOf(current, member);
  if (same(part, value)) {
    return undefined;
  }
  return {
    next: member === undefined ? value : withMember(current, member, value),
    remember: part === undefined ? {} : { prev: part },
  };
}

/**
 * What to write on leaving Zen: the remembered value, or undefined to
 * remove the setting. Null when there is nothing to do: Zen didn't write
 * it, or the setting no longer holds Zen's value.
 */
export function leaveZen(
  current: unknown,
  value: unknown,
  remembered: Remembered | undefined,
  member?: string,
): { next: unknown } | null {
  const part = member === undefined ? current : memberOf(current, member);
  if (!remembered || !same(part, value)) {
    return null;
  }
  return {
    next:
      member === undefined
        ? remembered.prev
        : withMember(current, member, remembered.prev),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function memberOf(object: unknown, member: string): unknown {
  return isRecord(object) ? object[member] : undefined;
}

/** `object` with `member` set to `value` (removed when undefined). */
function withMember(
  object: unknown,
  member: string,
  value: unknown,
): Record<string, unknown> | undefined {
  const next = isRecord(object) ? { ...object } : {};
  if (value === undefined) {
    delete next[member];
  } else {
    next[member] = value;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
