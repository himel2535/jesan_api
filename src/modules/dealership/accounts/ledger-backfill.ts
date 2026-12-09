/**
 * Brings the general ledger (`business_ledger_entries`) in line with the documents it mirrors.
 *
 *   npm run ledger:backfill -- --business <slug>                    dry run (default): writes nothing
 *   npm run ledger:backfill -- --business <slug> --json             the same report as JSON
 *   npm run ledger:backfill -- --business <slug> --commit --fingerprint <printed by the dry run> [--actor <user id>]
 *   npm run ledger:backfill -- --business <slug> --rollback <run id> [--actor <user id>]
 *
 * Take a backup of the database first (on Neon: a branch or a restore point). Then read the dry
 * run: what it would append (documents with no ledger entry, most of them from before the ledger
 * went live on 2026-11-20), what it would restate (entries whose amount, method or date no longer
 * match their document), and what it only lists for a person to look at (duplicates, entries of
 * voided documents, supplier payments).
 */
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../../../app.module';
import { PrismaService } from '../../../core/database/prisma.service';
import { LedgerBackfillService } from './ledger-backfill.service';

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

async function main(): Promise<void> {
  const log = new Logger('ledger:backfill');
  const slug = option('business');
  if (!slug) throw new Error('--business <slug> is required');
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const prisma = app.get(PrismaService);
    const service = app.get(LedgerBackfillService);
    const business = await prisma.client.business.findUniqueOrThrow({
      where: { slug },
      select: { id: true },
    });
    const actor =
      option('actor') ??
      (
        await prisma.client.user.findFirstOrThrow({
          where: { isPlatformOwner: true, isActive: true },
          select: { id: true },
          orderBy: { createdAt: 'asc' },
        })
      ).id;

    const rollback = option('rollback');
    if (rollback) {
      const done = await service.rollback(business.id, rollback, actor);
      log.log(`Rolled back run ${rollback}: ${String(done.voided)} appended row(s) voided.`);
      return;
    }

    const report = await service.plan(business.id);
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      for (const [type, totals] of Object.entries(report.byType)) {
        log.log(
          `${type}: ${String(totals.activeSources)} active, ${String(totals.missing)} with no ledger entry ` +
            `(${String(totals.missingBeforeGoLive)} dated before ${report.goLive}, ${totals.missingAmount} in all), ` +
            `${String(totals.stale)} out of date`,
        );
      }
      for (const entry of report.missing) {
        log.log(
          `  append  ${entry.type} ${entry.code ?? entry.id}  ${entry.date}  ${entry.amount}  ${entry.method ?? '-'}` +
            (entry.inOpeningMonth ? '  (in a typed opening-balance month)' : ''),
        );
      }
      for (const entry of report.stale) {
        log.log(
          `  restate ${entry.type} ${entry.code ?? entry.id}  ` +
            `${entry.ledger.date} ${entry.ledger.amount} ${entry.ledger.method ?? '-'} -> ` +
            `${entry.source.date} ${entry.source.amount} ${entry.source.method ?? '-'}`,
        );
      }
      for (const entry of report.reportOnly) {
        log.warn(
          `  look at ${entry.problem}: ledger row ${entry.ledgerId} (${entry.type} ${entry.referenceId ?? ''}) ${entry.date} ${entry.amount}`,
        );
      }
      if (report.supplierPayments.count > 0) {
        log.warn(
          `  ${String(report.supplierPayments.count)} active supplier payment(s), ${report.supplierPayments.amount} in all: ` +
            'each may count a purchase a second time. Not changed by this command.',
        );
      }
      log.log(`Fingerprint: ${report.fingerprint}`);
    }

    if (!process.argv.includes('--commit')) {
      log.log('Dry run: nothing was written.');
      return;
    }
    const fingerprint = option('fingerprint');
    if (!fingerprint)
      throw new Error('--commit needs --fingerprint <value printed by the dry run>');
    const done = await service.commit(business.id, { fingerprint, actorUserId: actor });
    log.log(
      `Committed run ${done.runId}: ${String(done.appended)} appended, ${String(done.restated)} restated. ` +
        `Roll back the appended rows with --rollback ${done.runId}.`,
    );
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error('ledger:backfill failed:', error);
  process.exitCode = 1;
});
