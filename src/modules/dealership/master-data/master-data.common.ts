import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { BusinessAccess } from '../../../core/common/request-context';
import { badRequest, codeSubject, conflict, notFoundError } from '../../../core/errors';

export const PAGE_SIZE = 10;

/** The last one added on top: the order of every list (2026-12-25). */
export const newestAdded = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

/** `?sort=name`: the lists people choose from in a form stay in name order. */
export const SORTS = ['newest', 'name'] as const;
export type Sort = (typeof SORTS)[number];

export const SUPPLIER_SORTS = ['newest', 'name', 'balance'] as const;
export type SupplierSort = (typeof SUPPLIER_SORTS)[number];

/**
 * Customers also sort by `area`: grouped by the area's order, newest first
 * within each area (customers with no area come last). It is the default.
 */
export const CUSTOMER_SORTS = ['area', 'newest', 'name', 'balance'] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

export interface Actor {
  userId: string;
  ip?: string | undefined;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export function requirePermission(access: BusinessAccess, key: string): void {
  if (!access.permissions.has(key)) {
    throw new ForbiddenException('Access denied');
  }
}

/** `active=true|false|all` as a Prisma filter. */
export function activeFilter(active: 'true' | 'false' | 'all'): { isActive?: boolean } {
  return active === 'all' ? {} : { isActive: active === 'true' };
}

/** A change with financial weight must say why. */
export function requireReason(reason: string | undefined): string {
  if (!reason) {
    throw badRequest('REASON_REQUIRED', 'A reason is required for this change', 'reason');
  }
  return reason;
}

export function notFound(what: string): never {
  throw notFoundError(`${codeSubject(what)}_NOT_FOUND`, `${what} not found`);
}

export interface DuplicateRule {
  code: string;
  field: string;
  message: string;
}

/**
 * Turns a unique-constraint violation into a 409 with a stable code and the
 * field at fault, keyed by a hint found in the constraint (column name).
 * Never says anything about the record that already exists.
 */
export function rethrowUnique(error: unknown, rules: Record<string, DuplicateRule>): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    const detail = JSON.stringify(error.meta ?? {}) + error.message;
    for (const [hint, rule] of Object.entries(rules)) {
      if (detail.includes(hint)) {
        throw conflict(rule.code, rule.message, rule.field);
      }
    }
    throw conflict('RECORD_DUPLICATE', 'This record already exists');
  }
  throw error;
}

/** Field-by-field before/after for the audit log; only fields that changed. */
export function diff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, { before: unknown; after: unknown }> {
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  // Values are plain strings, numbers, booleans or null (money as fixed strings).
  const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
  for (const [field, value] of Object.entries(after)) {
    if (value !== undefined && !same(before[field] ?? null, value)) {
      changes[field] = { before: before[field] ?? null, after: value };
    }
  }
  return changes;
}
