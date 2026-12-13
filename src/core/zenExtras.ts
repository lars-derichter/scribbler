/**
 * What Zen mode changes in a project's settings on top of VS Code's own Zen
 * settings, and how it puts them back. Entering remembers the value it
 * replaced; leaving restores it, but only while the setting still holds
 * Zen's value, so a change the writer made in the meantime stays.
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
): { next: unknown; remember: Remembered } | undefined {
  if (same(current, value)) {
    return undefined;
  }
  return {
    next: value,
    remember: current === undefined ? {} : { prev: current },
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
): { next: unknown } | null {
  if (!remembered || !same(current, value)) {
    return null;
  }
  return { next: remembered.prev };
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
