import { Injectable } from '@nestjs/common';
import { fromDbDate, toDbDate } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { Actor } from '../master-data/master-data.common';
import { TerritoryScope } from '../territory/territory-scope.service';
import { PrismaService } from '../../../core/database/prisma.service';
import { notFoundError } from '../../../core/errors/app-error';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { productsById } from '../statements';
import { PartyReportQueryDto } from './dto/requests';
import { ZERO, type ScopedDb } from './report-helpers';
import { pageInfo, REPORT_PRINT_LIMIT, rowWindow } from './report-window';

const newestFirst = <K extends string>(date: K) =>
  [{ [date]: 'desc' }, { id: 'desc' }] as { [P in K | 'id']?: 'desc' }[];

/** `from`/`to` as a filter for one date column; `undefined` (no filter) when neither is given. */
function period({ from, to }: PartyReportQueryDto) {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: toDbDate(from) } : {}), ...(to ? { lte: toDbDate(to) } : {}) };
}

const windowOf = (query: PartyReportQueryDto, page: number) => rowWindow({ page, all: query.all });
const infoOf = (query: PartyReportQueryDto, page: number, total: number) =>
  pageInfo({ page, all: query.all }, total);

/** The bank or mobile accounts named by the rows, read once. */
async function accountsById(db: ScopedDb, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  const rows = wanted.length
    ? await db.paymentAccount.findMany({ where: { id: { in: wanted } }, ...accountRefSelect })
    : [];
  return new Map(rows.map((row) => [row.id, accountRef(row)]));
}

/**
 * Everything on one customer or supplier: what was ordered, delivered, bought and paid, at what
 * rate, and what is still to be delivered. Read only; voided records are left out. A section the
 * caller may not see is not read, and purchase prices need `product.cost.view`, as on the
 * purchase screens. Pending orders are always all of them, whatever period is chosen.
 */
@Injectable()
export class PartyReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: TerritoryScope,
  ) {}

  async customer(
    access: BusinessAccess,
    customerId: string,
    query: PartyReportQueryDto,
    actor: Actor,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    const [found, inScope] = await Promise.all([
      db.customer.findUnique({ where: { id: customerId }, select: { id: true } }),
      this.scope.customerInScope(access, actor, customerId),
    ]);
    // Outside a salesman's areas reads like a customer that does not exist.
    if (!found || !inScope) throw notFoundError('CUSTOMER_NOT_FOUND', 'Customer not found');

    const seesOrders = access.permissions.has('sale.view.all');
    const seesDeliveries = access.permissions.has('delivery.view');
    const seesCollections = access.permissions.has('collection.view');
    const orderWhere = { customerId, status: 'active', orderDate: period(query) };
    const deliveryWhere = { customerId, status: 'active', deliveryDate: period(query) };
    const collectionWhere = { customerId, status: 'active', collectionDate: period(query) };

    const orderSelect = {
      id: true,
      code: true,
      orderDate: true,
      deliveryStatus: true,
      totalQuantity: true,
      deliveredQuantity: true,
      totalAmount: true,
    } as const;

    const [orders, orderTotals, pending, deliveries, deliveryTotals, collections, methods] =
      await Promise.all([
        seesOrders
          ? db.salesOrder.findMany({
              where: orderWhere,
              orderBy: newestFirst('orderDate'),
              ...windowOf(query, query.orderPage),
              select: orderSelect,
            })
          : [],
        seesOrders
          ? db.salesOrder.aggregate({
              where: orderWhere,
              _count: { _all: true },
              _sum: { totalQuantity: true, totalAmount: true },
            })
          : null,
        seesOrders
          ? db.salesOrder.findMany({
              where: {
                customerId,
                status: 'active',
                deliveryStatus: { in: ['pending', 'partial'] },
              },
              orderBy: newestFirst('orderDate'),
              take: REPORT_PRINT_LIMIT,
              select: orderSelect,
            })
          : [],
        seesDeliveries
          ? db.delivery.findMany({
              where: deliveryWhere,
              orderBy: newestFirst('deliveryDate'),
              ...windowOf(query, query.deliveryPage),
              select: {
                id: true,
                code: true,
                orderId: true,
                deliveryDate: true,
                totalQuantity: true,
                totalAmount: true,
              },
            })
          : [],
        seesDeliveries
          ? db.delivery.aggregate({
              where: deliveryWhere,
              _count: { _all: true },
              _sum: { totalQuantity: true, totalAmount: true },
            })
          : null,
        seesCollections
          ? db.collection.findMany({
              where: collectionWhere,
              orderBy: newestFirst('collectionDate'),
              ...windowOf(query, query.moneyPage),
              select: {
                id: true,
                code: true,
                collectionDate: true,
                method: true,
                accountId: true,
                amount: true,
                freightAmount: true,
                reference: true,
                note: true,
              },
            })
          : [],
        seesCollections
          ? db.collection.groupBy({
              by: ['method'],
              where: collectionWhere,
              _count: { _all: true },
              _sum: { amount: true },
            })
          : [],
      ]);

    const orderIds = [...new Set([...orders, ...pending].map((row) => row.id))];
    const [orderItems, deliveryItems, orderedByProduct, deliveredByProduct] = await Promise.all([
      orderIds.length
        ? db.salesOrderItem.findMany({
            where: { orderId: { in: orderIds } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        : [],
      deliveries.length
        ? db.deliveryItem.findMany({
            where: { deliveryId: { in: deliveries.map((row) => row.id) } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        : [],
      seesOrders
        ? db.salesOrderItem.groupBy({
            by: ['productId'],
            where: { order: orderWhere },
            _sum: { quantity: true, lineTotal: true },
          })
        : [],
      seesDeliveries
        ? db.deliveryItem.groupBy({
            by: ['productId'],
            where: { delivery: deliveryWhere },
            _sum: { quantity: true, lineTotal: true },
          })
        : [],
    ]);
    const [products, deliveryOrders, accounts] = await Promise.all([
      productsById(
        db,
        [...orderItems, ...deliveryItems, ...orderedByProduct, ...deliveredByProduct].map(
          (row) => row.productId,
        ),
      ),
      deliveries.length
        ? db.salesOrder.findMany({
            where: { id: { in: [...new Set(deliveries.map((row) => row.orderId))] } },
            select: { id: true, code: true },
          })
        : [],
      accountsById(
        db,
        collections.map((row) => row.accountId),
      ),
    ]);
    const orderCode = new Map(deliveryOrders.map((row) => [row.id, row.code]));

    const orderView = (row: (typeof orders)[number]) => ({
      id: row.id,
      code: row.code,
      date: fromDbDate(row.orderDate),
      deliveryStatus: row.deliveryStatus,
      totalQuantity: row.totalQuantity.toString(),
      deliveredQuantity: row.deliveredQuantity.toString(),
      totalAmount: moneyString(row.totalAmount),
      items: orderItems
        .filter((item) => item.orderId === row.id)
        .map((item) => ({
          product: products.get(item.productId),
          quantity: item.quantity.toString(),
          deliveredQuantity: item.deliveredQuantity.toString(),
          remainingQuantity: item.quantity.sub(item.deliveredQuantity).toString(),
          unitPrice: moneyString(item.unitPrice),
          lineTotal: moneyString(item.lineTotal),
        })),
    });

    const productIds = [
      ...new Set([...orderedByProduct, ...deliveredByProduct].map((row) => row.productId)),
    ];
    return {
      totals: {
        ...(orderTotals
          ? {
              orders: orderTotals._count._all,
              orderedQuantity: (orderTotals._sum.totalQuantity ?? ZERO).toString(),
              orderedAmount: moneyString(orderTotals._sum.totalAmount ?? ZERO),
            }
          : {}),
        ...(deliveryTotals
          ? {
              deliveries: deliveryTotals._count._all,
              deliveredQuantity: (deliveryTotals._sum.totalQuantity ?? ZERO).toString(),
              deliveredAmount: moneyString(deliveryTotals._sum.totalAmount ?? ZERO),
            }
          : {}),
        ...(seesCollections
          ? {
              collections: methods.reduce((sum, row) => sum + row._count._all, 0),
              collectedAmount: moneyString(
                methods.reduce((sum, row) => sum.add(row._sum.amount ?? ZERO), ZERO),
              ),
              methods: methods.map((row) => ({
                method: row.method,
                count: row._count._all,
                amount: moneyString(row._sum.amount ?? ZERO),
              })),
            }
          : {}),
      },
      products: productIds.map((productId) => {
        const ordered = orderedByProduct.find((row) => row.productId === productId);
        const delivered = deliveredByProduct.find((row) => row.productId === productId);
        return {
          product: products.get(productId),
          ...(seesOrders
            ? {
                orderedQuantity: (ordered?._sum.quantity ?? ZERO).toString(),
                orderedAmount: moneyString(ordered?._sum.lineTotal ?? ZERO),
              }
            : {}),
          ...(seesDeliveries
            ? {
                deliveredQuantity: (delivered?._sum.quantity ?? ZERO).toString(),
                deliveredAmount: moneyString(delivered?._sum.lineTotal ?? ZERO),
              }
            : {}),
        };
      }),
      ...(seesOrders
        ? {
            pendingOrders: pending.map(orderView),
            orders: {
              items: orders.map(orderView),
              ...infoOf(query, query.orderPage, orderTotals?._count._all ?? 0),
            },
          }
        : {}),
      ...(seesDeliveries
        ? {
            deliveries: {
              items: deliveries.map((row) => ({
                id: row.id,
                code: row.code,
                date: fromDbDate(row.deliveryDate),
                orderCode: orderCode.get(row.orderId) ?? '',
                totalQuantity: row.totalQuantity.toString(),
                totalAmount: moneyString(row.totalAmount),
                items: deliveryItems
                  .filter((item) => item.deliveryId === row.id)
                  .map((item) => ({
                    product: products.get(item.productId),
                    quantity: item.quantity.toString(),
                    unitPrice: moneyString(item.unitPrice),
                    lineTotal: moneyString(item.lineTotal),
                  })),
              })),
              ...infoOf(query, query.deliveryPage, deliveryTotals?._count._all ?? 0),
            },
          }
        : {}),
      ...(seesCollections
        ? {
            collections: {
              items: collections.map((row) => ({
                id: row.id,
                code: row.code,
                date: fromDbDate(row.collectionDate),
                method: row.method,
                account: row.accountId ? (accounts.get(row.accountId) ?? null) : null,
                amount: moneyString(row.amount),
                freightAmount: moneyString(row.freightAmount),
                reference: row.reference,
                note: row.note,
              })),
              ...infoOf(
                query,
                query.moneyPage,
                methods.reduce((sum, row) => sum + row._count._all, 0),
              ),
            },
          }
        : {}),
    };
  }

  async supplier(access: BusinessAccess, supplierId: string, query: PartyReportQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const found = await db.supplier.findUnique({ where: { id: supplierId }, select: { id: true } });
    if (!found) throw notFoundError('SUPPLIER_NOT_FOUND', 'Supplier not found');

    const seesPurchases = access.permissions.has('purchase.view');
    const seesPayments = access.permissions.has('supplier.payment.view');
    const seesCost = access.permissions.has('product.cost.view');
    const purchaseWhere = { supplierId, status: 'active', purchaseDate: period(query) };
    const paymentWhere = { supplierId, status: 'active', paymentDate: period(query) };

    const [purchases, purchaseTotals, payments, methods] = await Promise.all([
      seesPurchases
        ? db.purchase.findMany({
            where: purchaseWhere,
            orderBy: newestFirst('purchaseDate'),
            ...windowOf(query, query.purchasePage),
            select: {
              id: true,
              code: true,
              purchaseDate: true,
              supplierReference: true,
              totalQuantity: true,
              totalAmount: true,
              paidAmount: true,
              paymentMethod: true,
            },
          })
        : [],
      seesPurchases
        ? db.purchase.aggregate({
            where: purchaseWhere,
            _count: { _all: true },
            _sum: { totalQuantity: true, totalAmount: true, paidAmount: true },
          })
        : null,
      seesPayments
        ? db.supplierPayment.findMany({
            where: paymentWhere,
            orderBy: newestFirst('paymentDate'),
            ...windowOf(query, query.moneyPage),
            select: {
              id: true,
              code: true,
              paymentDate: true,
              method: true,
              amount: true,
              reference: true,
              note: true,
            },
          })
        : [],
      seesPayments
        ? db.supplierPayment.groupBy({
            by: ['method'],
            where: paymentWhere,
            _count: { _all: true },
            _sum: { amount: true },
          })
        : [],
    ]);
    const [items, byProduct] = await Promise.all([
      purchases.length
        ? db.purchaseItem.findMany({
            where: { purchaseId: { in: purchases.map((row) => row.id) } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        : [],
      seesPurchases
        ? db.purchaseItem.groupBy({
            by: ['productId'],
            where: { purchase: purchaseWhere },
            _sum: { quantity: true, lineTotal: true },
          })
        : [],
    ]);
    const products = await productsById(
      db,
      [...items, ...byProduct].map((row) => row.productId),
    );
    const paymentCount = methods.reduce((sum, row) => sum + row._count._all, 0);

    return {
      totals: {
        ...(purchaseTotals
          ? {
              purchases: purchaseTotals._count._all,
              purchasedQuantity: (purchaseTotals._sum.totalQuantity ?? ZERO).toString(),
              ...(seesCost
                ? {
                    purchasedAmount: moneyString(purchaseTotals._sum.totalAmount ?? ZERO),
                    paidAtPurchase: moneyString(purchaseTotals._sum.paidAmount ?? ZERO),
                  }
                : {}),
            }
          : {}),
        ...(seesPayments
          ? {
              payments: paymentCount,
              paymentAmount: moneyString(
                methods.reduce((sum, row) => sum.add(row._sum.amount ?? ZERO), ZERO),
              ),
              methods: methods.map((row) => ({
                method: row.method,
                count: row._count._all,
                amount: moneyString(row._sum.amount ?? ZERO),
              })),
            }
          : {}),
      },
      products: byProduct.map((row) => ({
        product: products.get(row.productId),
        purchasedQuantity: (row._sum.quantity ?? ZERO).toString(),
        ...(seesCost ? { purchasedAmount: moneyString(row._sum.lineTotal ?? ZERO) } : {}),
      })),
      ...(seesPurchases
        ? {
            purchases: {
              items: purchases.map((row) => ({
                id: row.id,
                code: row.code,
                date: fromDbDate(row.purchaseDate),
                supplierReference: row.supplierReference,
                totalQuantity: row.totalQuantity.toString(),
                ...(seesCost
                  ? {
                      totalAmount: moneyString(row.totalAmount),
                      paidAmount: moneyString(row.paidAmount),
                      paymentMethod: row.paymentMethod,
                    }
                  : {}),
                items: items
                  .filter((item) => item.purchaseId === row.id)
                  .map((item) => ({
                    product: products.get(item.productId),
                    quantity: item.quantity.toString(),
                    ...(seesCost
                      ? {
                          unitPrice: moneyString(item.unitPrice),
                          lineTotal: moneyString(item.lineTotal),
                        }
                      : {}),
                  })),
              })),
              ...infoOf(query, query.purchasePage, purchaseTotals?._count._all ?? 0),
            },
          }
        : {}),
      ...(seesPayments
        ? {
            payments: {
              items: payments.map((row) => ({
                id: row.id,
                code: row.code,
                date: fromDbDate(row.paymentDate),
                method: row.method,
                amount: moneyString(row.amount),
                reference: row.reference,
                note: row.note,
              })),
              ...infoOf(query, query.moneyPage, paymentCount),
            },
          }
        : {}),
    };
  }
}
