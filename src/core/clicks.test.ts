import { describe, expect, it } from 'vitest';
import { ClickTracker } from './clicks';

function tracker() {
  let time = 0;
  const clicks = new ClickTracker(() => time);
  return {
    clicks,
    at: (ms: number) => {
      time = ms;
    },
  };
}

describe('ClickTracker', () => {
  it('counts a second click soon after the first one as a double click', () => {
    const { clicks, at } = tracker();
    expect(clicks.click('a')).toBe(false);
    at(300);
    clicks.done('a');
    at(700);
    expect(clicks.click('a')).toBe(true);
  });

  it('measures from the end of the first click', () => {
    const { clicks, at } = tracker();
    clicks.click('a');
    at(2000); // a slow open
    clicks.done('a');
    at(2100);
    expect(clicks.click('a')).toBe(true);
  });

  it('needs the same item and a short gap', () => {
    const { clicks, at } = tracker();
    clicks.click('a');
    clicks.done('a');
    expect(clicks.click('b')).toBe(false);
    clicks.done('b');
    at(500);
    expect(clicks.click('b')).toBe(false);
  });

  it('starts over after a double click', () => {
    const { clicks } = tracker();
    clicks.click('a');
    clicks.done('a');
    expect(clicks.click('a')).toBe(true);
    expect(clicks.click('a')).toBe(false);
  });

  it('uses the real clock by default', () => {
    const clicks = new ClickTracker();
    clicks.done('a');
    expect(clicks.click('a')).toBe(true);
  });
});
