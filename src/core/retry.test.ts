import { describe, expect, it } from 'vitest';
import { BUSY_DELAYS, retryWhileBusy } from './retry';

const busy = (code: string) =>
  Object.assign(new Error(`${code}: operation not permitted`), { code });

/** An operation that fails with `errors` in turn, then returns 'done'. */
function failing(...errors: Error[]) {
  let calls = 0;
  const operation = () => {
    const error = errors[calls++];
    return error ? Promise.reject(error) : Promise.resolve('done');
  };
  return { operation, calls: () => calls };
}

function recordSleeps() {
  const waits: number[] = [];
  return {
    waits,
    sleep: (ms: number) => {
      waits.push(ms);
      return Promise.resolve();
    },
  };
}

describe('retryWhileBusy', () => {
  it('tries again on Windows while the file is busy', async () => {
    const { waits, sleep } = recordSleeps();
    const { operation, calls } = failing(
      busy('EPERM'),
      busy('EBUSY'),
      busy('EACCES'),
    );
    await expect(
      retryWhileBusy(operation, { platform: 'win32', sleep }),
    ).resolves.toBe('done');
    expect(calls()).toBe(4);
    expect(waits).toEqual(BUSY_DELAYS.slice(0, 3));
  });

  it('gives up after about 2 s with the first error', async () => {
    const { waits, sleep } = recordSleeps();
    const first = busy('EPERM');
    const errors = [first, ...BUSY_DELAYS.map(() => busy('EBUSY'))];
    const { operation, calls } = failing(...errors, busy('EBUSY'));
    await expect(
      retryWhileBusy(operation, { platform: 'win32', sleep }),
    ).rejects.toBe(first);
    expect(calls()).toBe(BUSY_DELAYS.length + 1);
    const total = waits.reduce((sum, ms) => sum + ms, 0);
    expect(total).toBeGreaterThanOrEqual(1500);
    expect(total).toBeLessThanOrEqual(2500);
  });

  it('throws other errors at once, also after a busy one', async () => {
    const { sleep } = recordSleeps();
    const missing = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    const once = failing(missing);
    await expect(
      retryWhileBusy(once.operation, { platform: 'win32', sleep }),
    ).rejects.toBe(missing);
    expect(once.calls()).toBe(1);

    const later = failing(busy('EPERM'), missing);
    await expect(
      retryWhileBusy(later.operation, { platform: 'win32', sleep }),
    ).rejects.toBe(missing);
    expect(later.calls()).toBe(2);
  });

  it('never retries on other platforms, where the codes mean no permission', async () => {
    const { waits, sleep } = recordSleeps();
    for (const platform of ['darwin', 'linux']) {
      const error = busy('EACCES');
      const { operation, calls } = failing(error);
      await expect(retryWhileBusy(operation, { platform, sleep })).rejects.toBe(
        error,
      );
      expect(calls()).toBe(1);
    }
    expect(waits).toEqual([]);
  });

  it('throws at once when the target is read-only', async () => {
    const { waits, sleep } = recordSleeps();
    const stats: string[] = [];
    const lstat = (path: string) => {
      stats.push(path);
      return Promise.resolve({ mode: 0o100444 });
    };
    for (const code of ['EPERM', 'EACCES']) {
      const error = busy(code);
      const { operation, calls } = failing(error, error, error);
      await expect(
        retryWhileBusy(operation, {
          platform: 'win32',
          sleep,
          target: 'C:\\novel\\draft\\a.md',
          lstat,
        }),
      ).rejects.toBe(error);
      expect(calls()).toBe(1);
    }
    expect(waits).toEqual([]);
    expect(stats).toEqual(['C:\\novel\\draft\\a.md', 'C:\\novel\\draft\\a.md']);
  });

  it('still waits for a busy target that can be written, or none', async () => {
    const { waits, sleep } = recordSleeps();
    const writable = () => Promise.resolve({ mode: 0o100644 });
    const missing = () =>
      Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    for (const lstat of [writable, missing]) {
      const { operation, calls } = failing(busy('EPERM'), busy('EPERM'));
      await expect(
        retryWhileBusy(operation, {
          platform: 'win32',
          sleep,
          target: 'a.md',
          lstat,
        }),
      ).resolves.toBe('done');
      expect(calls()).toBe(3);
    }
    expect(waits).toEqual([
      ...BUSY_DELAYS.slice(0, 2),
      ...BUSY_DELAYS.slice(0, 2),
    ]);
    // EBUSY is never a read-only file: no look at the target.
    let looked = 0;
    const once = failing(busy('EBUSY'));
    await retryWhileBusy(once.operation, {
      platform: 'win32',
      sleep,
      target: 'a.md',
      lstat: () => {
        looked++;
        return Promise.resolve({ mode: 0o100444 });
      },
    });
    expect(looked).toBe(0);
  });

  it('waits for real by default', async () => {
    const { operation, calls } = failing(busy('EBUSY'));
    await expect(
      retryWhileBusy(operation, { platform: 'win32', delays: [1] }),
    ).resolves.toBe('done');
    expect(calls()).toBe(2);
  });
});
