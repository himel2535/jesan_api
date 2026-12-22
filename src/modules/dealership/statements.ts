import type { PrismaService } from '../../core/database/prisma.service';

/** The products named on a statement's lines, read once by id. */
export async function productsById(db: ReturnType<PrismaService['forBusiness']>, ids: string[]) {
  const rows = ids.length
    ? await db.product.findMany({
        where: { id: { in: [...new Set(ids)] } },
        select: { id: true, code: true, nameEn: true, nameBn: true, unitKey: true },
      })
    : [];
  return new Map(rows.map((row) => [row.id, row]));
}
