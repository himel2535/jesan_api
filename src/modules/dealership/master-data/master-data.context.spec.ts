import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../core/database/prisma.service';
import { CONFIG_CACHE_TTL_MS, DealershipContext } from './master-data.context';

function setup() {
  const findUniqueOrThrow = vi.fn().mockResolvedValue({ config: {} });
  const prisma = { client: { business: { findUniqueOrThrow } } } as unknown as PrismaService;
  return { context: new DealershipContext(prisma), findUniqueOrThrow };
}

describe('DealershipContext config cache', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reads the database once for repeated requests of the same business', async () => {
    const { context, findUniqueOrThrow } = setup();
    await context.config('b1');
    await context.config('b1');
    expect(findUniqueOrThrow).toHaveBeenCalledTimes(1);
  });

  it('keeps businesses apart', async () => {
    const { context, findUniqueOrThrow } = setup();
    await context.config('b1');
    await context.config('b2');
    expect(findUniqueOrThrow).toHaveBeenCalledTimes(2);
  });

  it('reads again after invalidate, so a saved setting is seen at once', async () => {
    const { context, findUniqueOrThrow } = setup();
    await context.config('b1');
    context.invalidate('b1');
    await context.config('b1');
    expect(findUniqueOrThrow).toHaveBeenCalledTimes(2);
  });

  it('reads again once the time limit has passed', async () => {
    const { context, findUniqueOrThrow } = setup();
    await context.config('b1');
    vi.advanceTimersByTime(CONFIG_CACHE_TTL_MS + 1);
    await context.config('b1');
    expect(findUniqueOrThrow).toHaveBeenCalledTimes(2);
  });
});
