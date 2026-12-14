import { describe, expect, it } from 'vitest';
import { AttemptTracker } from './attempt-tracker';

const rule = { limit: 3, windowMs: 1000, lockMs: 5000 };

describe('AttemptTracker', () => {
  it('locks a key on the failure that reaches the limit, and only that one', () => {
    const tracker = new AttemptTracker();
    expect(tracker.fail('a', rule, 0)).toBe(false);
    expect(tracker.fail('a', rule, 1)).toBe(false);
    expect(tracker.isLocked('a', 2)).toBe(false);
    expect(tracker.fail('a', rule, 2)).toBe(true);
    expect(tracker.isLocked('a', 3)).toBe(true);
    expect(tracker.fail('a', rule, 4)).toBe(false);
  });

  it('keeps other keys free (another address is not locked out)', () => {
    const tracker = new AttemptTracker();
    for (let i = 0; i < 3; i += 1) tracker.fail('user|1.1.1.1', rule, i);
    expect(tracker.isLocked('user|1.1.1.1', 10)).toBe(true);
    expect(tracker.isLocked('user|2.2.2.2', 10)).toBe(false);
  });

  it('unlocks after the lock time and forgets old failures after the window', () => {
    const tracker = new AttemptTracker();
    for (let i = 0; i < 3; i += 1) tracker.fail('a', rule, i);
    expect(tracker.isLocked('a', 4999)).toBe(true);
    expect(tracker.isLocked('a', 5003)).toBe(false);

    tracker.fail('b', rule, 0);
    tracker.fail('b', rule, 1);
    expect(tracker.fail('b', rule, 2000)).toBe(false); // window passed: counting restarts
  });

  it('clear forgets a key', () => {
    const tracker = new AttemptTracker();
    for (let i = 0; i < 3; i += 1) tracker.fail('a', rule, i);
    tracker.clear('a');
    expect(tracker.isLocked('a', 5)).toBe(false);
  });
});
