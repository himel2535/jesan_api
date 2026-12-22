/**
 * Recomputes every business's typed months' `dueAmount` from the formula (the month before plus
 * this month's sales less its collection), oldest first. One-time use: `dueAmount` used to be
 * typed by hand; this brings rows typed before that changed in line with the server's own figure.
 * Safe to run more than once (a month already correct is left alone, so a repeat run changes
 * nothing).
 *
 *   npm run opening-balance:recompute -- --business <slug>              dry run: writes nothing
 *   npm run opening-balance:recompute -- --all                          dry run, every business
 *   npm run opening-balance:recompute -- --business <slug> --commit [--actor <user id>]
 *   npm run opening-balance:recompute -- --all --commit [--actor <user id>]
 *
 * Read the dry run first: it lists, per business, which months would move and from what to what.
 */
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../../../app.module';
import { PrismaService } from '../../../core/database/prisma.service';
import { OpeningBalancesService } from './opening-balances.service';

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

async function main(): Promise<void> {
  const log = new Logger('opening-balance:recompute');
  const slug = option('business');
  const all = process.argv.includes('--all');
  if (!slug && !all) throw new Error('--business <slug> or --all is required');
  const commit = process.argv.includes('--commit');

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const prisma = app.get(PrismaService);
    const service = app.get(OpeningBalancesService);
    const actor =
      option('actor') ??
      (
        await prisma.client.user.findFirstOrThrow({
          where: { isPlatformOwner: true, isActive: true },
          select: { id: true },
          orderBy: { createdAt: 'asc' },
        })
      ).id;

    const businesses = slug
      ? [
          await prisma.client.business.findUniqueOrThrow({
            where: { slug },
            select: { id: true, slug: true },
          }),
        ]
      : await prisma.client.business.findMany({
          select: { id: true, slug: true },
          orderBy: { slug: 'asc' },
        });

    let totalChanged = 0;
    for (const business of businesses) {
      const changes = await service.recomputeDue(business.id, actor, commit);
      if (changes.length === 0) continue;
      totalChanged += changes.length;
      log.log(`${business.slug}:`);
      for (const change of changes) {
        log.log(`  ${String(change.period)}  ${change.from} -> ${change.to}`);
      }
    }

    if (totalChanged === 0) {
      log.log('Nothing to recompute: every typed month already matches the formula.');
    } else if (!commit) {
      log.log(`Dry run: ${String(totalChanged)} month(s) would change. Nothing was written.`);
    } else {
      log.log(`Committed: ${String(totalChanged)} month(s) recomputed.`);
    }
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error('opening-balance:recompute failed:', error);
  process.exitCode = 1;
});
