import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../core/database/prisma.service';
import { DealershipConfig, parseDealershipConfig } from '../dealership.config';

/**
 * How long a business's settings are kept in memory. Almost every request reads them (units,
 * time zone, cash methods), and they change rarely: the one writer in this app drops the entry
 * itself (`invalidate`), so the window only matters for a change made from outside the app
 * (a script or a hand edit), which then shows within this time.
 */
export const CONFIG_CACHE_TTL_MS = 30_000;

interface CachedConfig {
  expiresAt: number;
  config: DealershipConfig;
}

/** Reads the dealership settings of a business (units, code prefixes). */
@Injectable()
export class DealershipContext {
  private readonly cache = new Map<string, CachedConfig>();

  constructor(private readonly prisma: PrismaService) {}

  async config(businessId: string): Promise<DealershipConfig> {
    const cached = this.cache.get(businessId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.config;
    }
    const business = await this.prisma.client.business.findUniqueOrThrow({
      where: { id: businessId },
      select: { config: true },
    });
    const config = parseDealershipConfig(business.config);
    this.cache.set(businessId, { expiresAt: Date.now() + CONFIG_CACHE_TTL_MS, config });
    return config;
  }

  /** Forget a business's cached settings. Call it after the settings were written. */
  invalidate(businessId: string): void {
    this.cache.delete(businessId);
  }
}
