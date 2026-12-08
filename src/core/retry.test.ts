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

  it('waits for real by default', async () => {
    const { operation, calls } = failing(busy('EBUSY'));
    await expect(
      retryWhileBusy(operation, { platform: 'win32', delays: [1] }),
    ).resolves.toBe('done');
    expect(calls()).toBe(2);
  });
});
