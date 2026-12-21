import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { DatabaseResetGuard } from './database-reset.guard';

function guardWith(env: Record<string, string>, owner: boolean) {
  const config = { get: (key: string) => env[key] };
  const prisma = {
    client: {
      user: { findUnique: () => Promise.resolve({ isPlatformOwner: owner, isActive: true }) },
    },
  };
  return new DatabaseResetGuard(config as never, prisma as never);
}
const context = {
  switchToHttp: () => ({ getRequest: () => ({ auth: { userId: 'u1' } }) }),
} as unknown as ExecutionContext;

describe('DatabaseResetGuard', () => {
  it('is closed unless ALLOW_DB_RESET is true', async () => {
    await expect(
      guardWith({ NODE_ENV: 'production' }, true).canActivate(context),
    ).rejects.toThrow();
    await expect(
      guardWith({ NODE_ENV: 'development', ALLOW_DB_RESET: 'false' }, true).canActivate(context),
    ).rejects.toThrow();
  });

  it('opens in any NODE_ENV (production too) when the switch is true, for the platform owner', async () => {
    for (const NODE_ENV of ['development', 'production']) {
      await expect(
        guardWith({ NODE_ENV, ALLOW_DB_RESET: 'true' }, true).canActivate(context),
      ).resolves.toBe(true);
    }
  });

  it('still refuses anyone who is not the platform owner', async () => {
    await expect(
      guardWith({ NODE_ENV: 'production', ALLOW_DB_RESET: 'true' }, false).canActivate(context),
    ).rejects.toThrow();
  });
});
