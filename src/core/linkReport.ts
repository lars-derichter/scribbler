/**
 * What a link update and its Undo say: the messages, kept out of the
 * extension so their wording can be tested.
 */

/** `1 link`, `2 links`. */
export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** `'A'`, `'A' and 'B'`, `'A', 'B' and 2 more`. */
export function quotedNames(titles: readonly string[]): string {
  const quoted = titles.map((title) => `'${title}'`);
  if (quoted.length > 3) {
    return `${quoted.slice(0, 2).join(', ')} and ${quoted.length - 2} more`;
  }
  const last = quoted.pop() ?? '';
  return quoted.length > 0 ? `${quoted.join(', ')} and ${last}` : last;
}

/**
 * What Undo of a link update says. `undone` links were put back in
 * `scribbles` files; `changed` links had changed since and were left;
 * `held` are the titles of scribbles a Scroll with unsaved changes shows.
 */
export function undoReport(result: {
  undone: number;
  scribbles: number;
  changed: number;
  held: readonly string[];
}): { level: 'info' | 'warning'; text: string } {
  const { undone, scribbles, changed, held } = result;
  const shows = (titles: readonly string[]) =>
    `a Scroll with unsaved changes shows ${quotedNames(titles)}`;
  if (undone === 0) {
    const why = [
      ...(changed > 0
        ? [
            `${changed === 1 ? 'the link' : `the ${changed} links`} changed since`,
          ]
        : []),
      ...(held.length > 0 ? [shows(held)] : []),
    ];
    return {
      level: 'warning',
      text: `Nothing to undo: ${why.length > 0 ? why.join(', and ') : 'the links are gone'}.`,
    };
  }
  const notes = [
    ...(changed > 0
      ? [
          `${plural(changed, 'link')} that changed since ${changed === 1 ? 'was' : 'were'} left as ${changed === 1 ? 'it is' : 'they are'}.`,
        ]
      : []),
    ...(held.length > 0
      ? [
          `Links in ${quotedNames(held)} were left as they are: a Scroll with unsaved changes shows ${held.length === 1 ? 'it' : 'them'}.`,
        ]
      : []),
  ];
  return {
    level: 'info',
    text: [
      `Put back ${plural(undone, 'link')} in ${plural(scribbles, 'scribble')}.`,
      ...notes,
    ].join(' '),
  };
}
