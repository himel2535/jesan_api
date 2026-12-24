import { describe, expect, it } from 'vitest';
import type { Prisma } from '../../../generated/prisma/client';
import { DEALERSHIP_TENANT_MODELS } from '../dealership.permissions';
import { LEFT_OUT_OF_BACKUP, readBusiness } from './backup-data';

describe('readBusiness', () => {
  it('reads every business table, or names the reason it is left out', async () => {
    const read = new Map<string, object>();
    const tx = new Proxy(
      {},
      {
        get: (_target, model: string) => ({
          findMany: (query: { where?: object }) => {
            read.set(`${model.charAt(0).toUpperCase()}${model.slice(1)}`, query.where ?? {});
            return Promise.resolve([]);
          },
        }),
      },
    ) as Prisma.TransactionClient;
    await readBusiness(tx, 'the-business');

    const missing = DEALERSHIP_TENANT_MODELS.filter(
      (model) => !read.has(model) && !LEFT_OUT_OF_BACKUP[model],
    );
    expect(missing).toEqual([]);
    // Each read is for this business alone.
    for (const model of DEALERSHIP_TENANT_MODELS) {
      const where = read.get(model);
      if (where) expect(where, model).toMatchObject({ businessId: 'the-business' });
    }
  });
});
