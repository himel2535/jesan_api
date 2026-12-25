import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { normalizePhone } from '../../../core/auth/identifier';
import { AuditService } from '../../../core/audit/audit.service';
import { fromDbDate } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, conflict, notFoundError } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import {
  Actor,
  PAGE_SIZE,
  diff,
  newestAdded,
  requireReason,
} from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { CreateInvestorDto, InvestorListQueryDto, UpdateInvestorDto } from './dto/requests';

export const INVESTOR_CODE_WIDTH = 4;

const ZERO = new Prisma.Decimal(0);

const investorNotFound = () => notFoundError('INVESTOR_NOT_FOUND', 'Investor not found');

function isUniqueViolation(error: unknown, hint: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    (JSON.stringify(error.meta ?? {}) + error.message).includes(hint)
  );
}

function phoneOrThrow(value: string): string {
  const phone = normalizePhone(value);
  if (!phone) {
    throw badRequest('PHONE_INVALID', 'Phone number is not valid', 'phone');
  }
  return phone;
}

/** "" and null both clear an optional text field. */
const emptyToNull = (value: string | null | undefined): string | null | undefined =>
  value === '' ? null : value;

const select = {
  id: true,
  code: true,
  name: true,
  phone: true,
  address: true,
  note: true,
  isActive: true,
  version: true,
  createdAt: true,
} satisfies Prisma.InvestorSelect;

type Row = Prisma.InvestorGetPayload<{ select: typeof select }>;

interface Figures {
  timesInvested: number;
  invested: Prisma.Decimal;
  timesWithdrawn: number;
  withdrawn: Prisma.Decimal;
  lastEntryDate: Date | null;
}

const noFigures = (): Figures => ({
  timesInvested: 0,
  invested: ZERO,
  timesWithdrawn: 0,
  withdrawn: ZERO,
  lastEntryDate: null,
});

const later = (a: Date | null, b: Date | null | undefined): Date | null =>
  b && (!a || b > a) ? b : a;

function personItem(row: Row, figures: Figures) {
  return {
    type: 'person' as const,
    id: row.id,
    code: row.code,
    name: row.name,
    business: null,
    phone: row.phone,
    address: row.address,
    note: row.note,
    isActive: row.isActive,
    version: row.version,
    timesInvested: figures.timesInvested,
    totalInvested: moneyString(figures.invested),
    timesWithdrawn: figures.timesWithdrawn,
    totalWithdrawn: moneyString(figures.withdrawn),
    net: moneyString(figures.invested.sub(figures.withdrawn)),
    capitalNet: null,
    loanNet: null,
    lastEntryDate: figures.lastEntryDate ? fromDbDate(figures.lastEntryDate) : null,
    createdAt: row.createdAt.toISOString(),
  };
}

interface BusinessFigures {
  business: { slug: string; nameEn: string; nameBn: string };
  capitalIn: Prisma.Decimal;
  capitalOut: Prisma.Decimal;
  loanIn: Prisma.Decimal;
  repaymentOut: Prisma.Decimal;
  timesInvested: number;
  timesWithdrawn: number;
  lastEntryDate: Date | null;
}

function businessItem(f: BusinessFigures) {
  const invested = f.capitalIn.add(f.loanIn);
  const withdrawn = f.capitalOut.add(f.repaymentOut);
  return {
    type: 'business' as const,
    id: null,
    code: null,
    name: f.business.nameEn,
    business: f.business,
    phone: null,
    address: null,
    note: null,
    isActive: true,
    version: null,
    timesInvested: f.timesInvested,
    totalInvested: moneyString(invested),
    timesWithdrawn: f.timesWithdrawn,
    totalWithdrawn: moneyString(withdrawn),
    net: moneyString(invested.sub(withdrawn)),
    capitalNet: moneyString(f.capitalIn.sub(f.capitalOut)),
    loanNet: moneyString(f.loanIn.sub(f.repaymentOut)),
    lastEntryDate: f.lastEntryDate ? fromDbDate(f.lastEntryDate) : null,
    createdAt: null,
  };
}

/**
 * The people (or parties) who put money into a business or take it out. A pure record: no login,
 * no profit share. Capital entries name one of them; this service never touches money itself.
 *
 * Besides the recorded investors, the list also shows every other business of the owner that
 * moved money into this one, as a "business" row. Those rows are read straight from the fund
 * transfers (nothing is entered or stored twice), so they always agree with the transfers and
 * with the fund position: what a business gave is capital and loans received from it, what it
 * got back is capital sent to it and loans repaid to it. Loans this business made to the other,
 * and repayments it received, are the other direction and do not count here.
 *
 * Owner only (`capital.view`, `capital.manage`).
 */
@Injectable()
export class InvestorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly counters: DocumentCounterService,
    private readonly audit: AuditService,
  ) {}

  async create(
    access: BusinessAccess,
    dto: CreateInvestorDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await this.findByKey(access, actor, idempotencyKey);
      if (existing) return { created: false, investor: existing };
    }
    const phone = dto.phone ? phoneOrThrow(dto.phone) : null;
    const config = await this.context.config(access.businessId);
    try {
      const id = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'investor');
        const created = await tx.investor.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.investor, number, INVESTOR_CODE_WIDTH),
            name: dto.name,
            phone,
            address: emptyToNull(dto.address) ?? null,
            note: emptyToNull(dto.note) ?? null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'investor.created',
            entityType: 'investor',
            entityId: created.id,
            changes: { code: created.code, name: dto.name },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return created.id;
      });
      return { created: true, investor: await this.get(access, id) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findByKey(access, actor, idempotencyKey);
        if (existing) return { created: false, investor: existing };
      }
      if (isUniqueViolation(error, 'phone')) {
        throw conflict('PHONE_DUPLICATE', 'This phone number is already used', 'phone');
      }
      throw error;
    }
  }

  /** Changes only the fields that differ. Turning an investor on or off needs a reason. */
  async update(access: BusinessAccess, id: string, dto: UpdateInvestorDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const current = await db.investor.findUnique({ where: { id }, select });
    if (!current) throw investorNotFound();

    const phone =
      dto.phone === undefined
        ? undefined
        : dto.phone === '' || dto.phone === null
          ? null
          : phoneOrThrow(dto.phone);
    const changes = diff(
      {
        name: current.name,
        phone: current.phone,
        address: current.address,
        note: current.note,
        isActive: current.isActive,
      },
      {
        name: dto.name,
        phone,
        address: dto.address === undefined ? undefined : (emptyToNull(dto.address) ?? null),
        note: dto.note === undefined ? undefined : (emptyToNull(dto.note) ?? null),
        isActive: dto.isActive,
      },
    );
    if (Object.keys(changes).length === 0) {
      throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
    }
    let reason: string | undefined;
    if ('isActive' in changes) {
      reason = requireReason(dto.reason);
    }

    try {
      await db.$transaction(async (tx) => {
        await tx.investor.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(phone !== undefined ? { phone } : {}),
            ...(dto.address !== undefined ? { address: emptyToNull(dto.address) ?? null } : {}),
            ...(dto.note !== undefined ? { note: emptyToNull(dto.note) ?? null } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            updatedBy: actor.userId,
            version: { increment: 1 },
          },
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'investor.updated',
            entityType: 'investor',
            entityId: id,
            changes: { ...changes, ...(reason ? { reason } : {}) },
            ip: actor.ip ?? null,
          },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error, 'phone')) {
        throw conflict('PHONE_DUPLICATE', 'This phone number is already used', 'phone');
      }
      throw error;
    }
    return this.get(access, id);
  }

  async get(access: BusinessAccess, id: string) {
    const db = this.prisma.forBusiness(access.businessId);
    const row = await db.investor.findUnique({ where: { id }, select });
    if (!row) throw investorNotFound();
    const figures = await this.personFigures(access.businessId, [id]);
    return personItem(row, figures.get(id) ?? noFigures());
  }

  /** One other business as an investor of this one; 404 when it never moved capital or a loan in. */
  async getBusiness(access: BusinessAccess, slug: string) {
    const rows = await this.businessRows(access.businessId, slug);
    const row = rows[0];
    if (!row) throw investorNotFound();
    return businessItem(row);
  }

  /**
   * Recorded investors first (the last one added on top), then businesses (by name). Paged in the database for the
   * people; the few business rows are appended after them.
   */
  async list(access: BusinessAccess, query: InvestorListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const search = query.search?.trim();
    const personWhere: Prisma.InvestorWhereInput = {
      ...(query.active === 'all' ? {} : { isActive: query.active === 'true' }),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { code: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search.replace(/[\s-]/g, '') } },
            ],
          }
        : {}),
    };
    const needle = search?.toLowerCase();
    const [businessAll, personTotal, totals, personCount] = await Promise.all([
      this.businessRows(access.businessId),
      db.investor.count({ where: personWhere }),
      this.totals(access.businessId),
      db.investor.count({ where: {} }),
    ]);
    // A business is never "inactive"; it only shows with the default and "all" filters.
    const businesses = (query.active === 'false' ? [] : businessAll)
      .filter(
        (b) =>
          !needle ||
          b.business.nameEn.toLowerCase().includes(needle) ||
          b.business.nameBn.toLowerCase().includes(needle),
      )
      .sort((a, b) => a.business.nameEn.localeCompare(b.business.nameEn));

    const skip = (query.page - 1) * PAGE_SIZE;
    const people =
      skip < personTotal
        ? await db.investor.findMany({
            where: personWhere,
            orderBy: query.sort === 'name' ? [{ name: 'asc' }, { id: 'asc' }] : newestAdded,
            skip,
            take: PAGE_SIZE,
            select,
          })
        : [];
    const figures = await this.personFigures(
      access.businessId,
      people.map((p) => p.id),
    );
    const items: (ReturnType<typeof personItem> | ReturnType<typeof businessItem>)[] = people.map(
      (p) => personItem(p, figures.get(p.id) ?? noFigures()),
    );
    const room = PAGE_SIZE - items.length;
    if (room > 0) {
      const businessSkip = Math.max(0, skip - personTotal);
      items.push(...businesses.slice(businessSkip, businessSkip + room).map(businessItem));
    }

    return {
      items,
      summary: { ...totals, investorCount: personCount, businessCount: businessAll.length },
      page: query.page,
      pageSize: PAGE_SIZE,
      total: personTotal + businesses.length,
    };
  }

  /** Per-investor figures of active capital entries, one grouped query for the whole page. */
  private async personFigures(businessId: string, ids: string[]): Promise<Map<string, Figures>> {
    const result = new Map<string, Figures>();
    if (ids.length === 0) return result;
    const rows = await this.prisma.forBusiness(businessId).capitalEntry.groupBy({
      by: ['investorId', 'kind'],
      where: { investorId: { in: ids }, status: 'active' },
      _sum: { amount: true },
      _count: { _all: true },
      _max: { entryDate: true },
    });
    for (const row of rows) {
      const figures = result.get(row.investorId) ?? noFigures();
      const amount = row._sum.amount ?? ZERO;
      if (row.kind === 'investment') {
        figures.timesInvested += row._count._all;
        figures.invested = figures.invested.add(amount);
      } else {
        figures.timesWithdrawn += row._count._all;
        figures.withdrawn = figures.withdrawn.add(amount);
      }
      figures.lastEntryDate = later(figures.lastEntryDate, row._max.entryDate);
      result.set(row.investorId, figures);
    }
    return result;
  }

  /**
   * The other businesses that appear as investors, with what they gave and got back. Capital moves
   * count in both directions (it is the same pool of capital), a loan counts only as received and
   * a repayment only as sent: those are the two halves of what this business owes them.
   */
  private async businessRows(businessId: string, slug?: string): Promise<BusinessFigures[]> {
    const db = this.prisma.forBusiness(businessId);
    const groups = await db.fundTransfer.groupBy({
      by: ['counterpartBusinessId', 'side', 'kind'],
      where: {
        status: 'active',
        OR: [{ kind: 'capital' }, { kind: 'loan', side: 'in' }, { kind: 'repayment', side: 'out' }],
        ...(slug ? { counterpart: { slug } } : {}),
      },
      _sum: { amount: true },
      _count: { _all: true },
      _max: { entryDate: true },
    });
    if (groups.length === 0) return [];
    const ids = [...new Set(groups.map((g) => g.counterpartBusinessId))];
    const businesses = await this.prisma.client.business.findMany({
      where: { id: { in: ids } },
      select: { id: true, slug: true, nameEn: true, nameBn: true },
    });
    const byId = new Map<string, BusinessFigures>();
    for (const b of businesses) {
      byId.set(b.id, {
        business: { slug: b.slug, nameEn: b.nameEn, nameBn: b.nameBn },
        capitalIn: ZERO,
        capitalOut: ZERO,
        loanIn: ZERO,
        repaymentOut: ZERO,
        timesInvested: 0,
        timesWithdrawn: 0,
        lastEntryDate: null,
      });
    }
    for (const g of groups) {
      const f = byId.get(g.counterpartBusinessId);
      if (!f) continue;
      const amount = g._sum.amount ?? ZERO;
      const count = g._count._all;
      if (g.kind === 'capital' && g.side === 'in') {
        f.capitalIn = f.capitalIn.add(amount);
        f.timesInvested += count;
      } else if (g.kind === 'loan') {
        f.loanIn = f.loanIn.add(amount);
        f.timesInvested += count;
      } else if (g.kind === 'capital') {
        f.capitalOut = f.capitalOut.add(amount);
        f.timesWithdrawn += count;
      } else {
        f.repaymentOut = f.repaymentOut.add(amount);
        f.timesWithdrawn += count;
      }
      f.lastEntryDate = later(f.lastEntryDate, g._max.entryDate);
    }
    return [...byId.values()];
  }

  /** Everything, whatever the list filter: recorded investors plus the business rows. */
  private async totals(businessId: string) {
    const db = this.prisma.forBusiness(businessId);
    const [entries, businesses] = await Promise.all([
      db.capitalEntry.groupBy({
        by: ['kind'],
        where: { status: 'active' },
        _sum: { amount: true },
      }),
      this.businessRows(businessId),
    ]);
    const of = (kind: string) => entries.find((e) => e.kind === kind)?._sum.amount ?? ZERO;
    let invested = of('investment');
    let withdrawn = of('withdrawal');
    let capitalNet = invested.sub(withdrawn);
    let loanNet = ZERO;
    for (const b of businesses) {
      invested = invested.add(b.capitalIn).add(b.loanIn);
      withdrawn = withdrawn.add(b.capitalOut).add(b.repaymentOut);
      capitalNet = capitalNet.add(b.capitalIn).sub(b.capitalOut);
      loanNet = loanNet.add(b.loanIn).sub(b.repaymentOut);
    }
    return {
      totalInvested: moneyString(invested),
      totalWithdrawn: moneyString(withdrawn),
      net: moneyString(invested.sub(withdrawn)),
      capitalNet: moneyString(capitalNet),
      loanNet: moneyString(loanNet),
    };
  }

  private async findByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).investor.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }
}
