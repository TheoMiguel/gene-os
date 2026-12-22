// @vitest-environment jsdom
import { markSessionRestored, whenSessionRestored } from './session';

describe('waiting for the saved session', () => {
  it('gives up after its timeout, so a launched file still opens without storage', async () => {
    const started = Date.now();
    await whenSessionRestored(20);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('settles as soon as the restore says it has finished', async () => {
    markSessionRestored();
    // A long timeout: resolving at all means the restore, not the clock, released it.
    await whenSessionRestored(10_000);
    expect(true).toBe(true);
  });
});
