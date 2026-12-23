import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEnv } from '../config/env.validation';
import { GlobalRateLimitGuard } from './global-rate-limit.guard';

function configOf(values: { API_RATE_LIMIT: number; NODE_ENV: NodeEnv }) {
  return { get: (key: keyof typeof values) => values[key] } as never;
}

function contextFor(ip: string) {
  const setHeader = vi.fn();
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ ip }),
      getResponse: () => ({ setHeader }),
    }),
  } as unknown as ExecutionContext;
  return { context, setHeader };
}

describe('GlobalRateLimitGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows requests up to the limit and blocks the one after, for that IP only', () => {
    const guard = new GlobalRateLimitGuard(
      configOf({ API_RATE_LIMIT: 3, NODE_ENV: NodeEnv.Production }),
    );
    const { context: a } = contextFor('1.1.1.1');
    const { context: b } = contextFor('2.2.2.2');

    expect(guard.canActivate(a)).toBe(true);
    expect(guard.canActivate(a)).toBe(true);
    expect(guard.canActivate(a)).toBe(true);
    expect(() => guard.canActivate(a)).toThrow(ThrottlerException);

    // Another address has its own budget.
    expect(guard.canActivate(b)).toBe(true);
  });

  it('sets Retry-After to the seconds left in the window when it blocks', () => {
    const guard = new GlobalRateLimitGuard(
      configOf({ API_RATE_LIMIT: 1, NODE_ENV: NodeEnv.Production }),
    );
    const { context, setHeader } = contextFor('3.3.3.3');

    expect(guard.canActivate(context)).toBe(true);
    vi.setSystemTime(40_000); // 40s into the 60s window
    expect(() => guard.canActivate(context)).toThrow(ThrottlerException);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', 20);
  });

  it('resets the count once the window has passed', () => {
    const guard = new GlobalRateLimitGuard(
      configOf({ API_RATE_LIMIT: 1, NODE_ENV: NodeEnv.Production }),
    );
    const { context } = contextFor('4.4.4.4');

    expect(guard.canActivate(context)).toBe(true);
    expect(() => guard.canActivate(context)).toThrow(ThrottlerException);

    vi.setSystemTime(60_001);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('is skipped in tests, however many requests one IP sends', () => {
    const guard = new GlobalRateLimitGuard(configOf({ API_RATE_LIMIT: 1, NODE_ENV: NodeEnv.Test }));
    const { context } = contextFor('5.5.5.5');

    for (let i = 0; i < 10; i += 1) {
      expect(guard.canActivate(context)).toBe(true);
    }
  });
});
