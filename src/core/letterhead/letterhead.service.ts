import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import type { BusinessAccess } from '../common/request-context';
import { PrismaService } from '../database/prisma.service';
import type { UpdateLetterheadDto } from './dto/letterhead.dto';
import {
  LETTERHEAD_TEXT_FIELDS,
  MAX_LETTERHEAD_PHONES,
  readLetterhead,
  type Letterhead,
} from './letterhead';

/**
 * The letterhead of one business: read by anyone who may print, written by the owner.
 *
 * It lives in the business's `config` JSONB under `letterhead`, beside the other
 * owner-set preferences, so adding a line needs no migration. Reading is a single
 * indexed lookup by id; the frontend asks once and caches it for the session.
 */
@Injectable()
export class LetterheadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(businessId: string): Promise<Letterhead> {
    const business = await this.prisma.client.business.findUniqueOrThrow({
      where: { id: businessId },
      select: { config: true },
    });
    return readLetterhead(business.config);
  }

  /**
   * Replaces the whole head in one transaction: fields the body leaves out are cleared,
   * so what prints is exactly what the owner saw in the form. The audit log keeps the
   * lines before and after (no personal data beyond what is printed on the pad itself).
   */
  async update(
    access: BusinessAccess,
    dto: UpdateLetterheadDto,
    actor: { userId: string; ip?: string | undefined },
  ): Promise<Letterhead> {
    const next = normalize(dto);
    const saved = await this.prisma.client.$transaction(async (tx) => {
      const business = await tx.business.findUniqueOrThrow({
        where: { id: access.businessId },
        select: { config: true },
      });
      const before = readLetterhead(business.config);
      const config = (business.config ?? {}) as Prisma.JsonObject;
      const nextConfig: Prisma.JsonObject = {
        ...config,
        letterhead: { ...next, phones: [...next.phones] },
      };
      await tx.business.update({
        where: { id: access.businessId },
        data: { config: nextConfig },
      });
      const changes = changedFields(before, next);
      if (Object.keys(changes).length > 0) {
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'letterhead.updated',
            entityType: 'business',
            entityId: access.businessId,
            changes,
            ip: actor.ip ?? null,
          },
          tx,
        );
      }
      return next;
    });
    return saved;
  }
}

/** The body as it will be stored: trimmed lines, blanks as `null`, blank phones dropped. */
function normalize(dto: UpdateLetterheadDto): Letterhead {
  const head = {} as Letterhead;
  for (const field of LETTERHEAD_TEXT_FIELDS) {
    const value = dto[field];
    head[field] = typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  }
  head.phones = (dto.phones ?? [])
    .map((phone) => phone.trim())
    .filter((phone) => phone !== '')
    .slice(0, MAX_LETTERHEAD_PHONES);
  return head;
}

/** Only the lines that actually moved, before and after, for the audit log. */
function changedFields(before: Letterhead, after: Letterhead): Prisma.JsonObject {
  const changes: Prisma.JsonObject = {};
  for (const field of LETTERHEAD_TEXT_FIELDS) {
    if (before[field] !== after[field]) {
      changes[field] = { before: before[field], after: after[field] };
    }
  }
  if (before.phones.join('|') !== after.phones.join('|')) {
    changes['phones'] = { before: before.phones, after: after.phones };
  }
  return changes;
}
