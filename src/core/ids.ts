/** A random number in [0, 1), like `Math.random`. */
export type RandomSource = () => number;

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
/** Attempts per length before the id grows by one character. */
const ATTEMPTS_PER_LENGTH = 10;
const MIN_LENGTH = 4;
const MAX_LENGTH = 6;

/**
 * A new node id: 4 lowercase base-36 characters, not in `taken`. After
 * repeated collisions the id grows to 5, then 6 characters.
 *
 * @throws Error when no free id turns up (only with a broken random source).
 */
export function newId(
  taken: ReadonlySet<string>,
  random: RandomSource = Math.random,
): string {
  for (let length = MIN_LENGTH; length <= MAX_LENGTH; length++) {
    const attempts =
      length === MAX_LENGTH ? ATTEMPTS_PER_LENGTH * 100 : ATTEMPTS_PER_LENGTH;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const id = randomId(length, random);
      if (!taken.has(id)) {
        return id;
      }
    }
  }
  throw new Error('Could not find a free scribble id');
}

function randomId(length: number, random: RandomSource): string {
  let id = '';
  for (let i = 0; i < length; i++) {
    const index = Math.floor(random() * ALPHABET.length);
    id += ALPHABET[Math.min(Math.max(index, 0), ALPHABET.length - 1)];
  }
  return id;
}
