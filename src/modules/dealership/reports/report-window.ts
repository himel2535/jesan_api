import { applyDecorators, BadRequestException, HttpStatus } from '@nestjs/common';
import { IsIn, IsOptional } from 'class-validator';
import { errorBody } from '../../../core/errors/app-error';
import { PAGE_SIZE } from '../master-data/master-data.common';

/**
 * The most rows one printed report may carry (`?all=true`). A printed report is one sheet per
 * window, so it cannot page; the cap keeps a wide window (a fiscal year by customer, say) from
 * pulling an unbounded list. Above it the answer is 400 `REPORT_TOO_LARGE` and the person picks a
 * shorter period.
 */
export const REPORT_PRINT_LIMIT = 2000;

/** `?all=true` on a list or statement: every row of the filter, for printing. */
export const PrintFlag = () => applyDecorators(IsOptional(), IsIn(['true', 'false']));

export interface ReportPaging {
  page: number;
  all?: 'true' | 'false' | undefined;
}

export function isPrint(query: ReportPaging): boolean {
  return query.all === 'true';
}

/**
 * The rows to read: one page of `PAGE_SIZE`, or, for a print, every row up to the cap (one past
 * it is never needed: the total is counted separately and checked by `pageInfo`).
 */
export function rowWindow(query: ReportPaging): { skip: number; take: number } {
  if (isPrint(query)) return { skip: 0, take: REPORT_PRINT_LIMIT };
  return { skip: (query.page - 1) * PAGE_SIZE, take: PAGE_SIZE };
}

/** The same window over a list already sorted in memory. */
export function sliceWindow<T>(query: ReportPaging, rows: T[]): T[] {
  const { skip, take } = rowWindow(query);
  return rows.slice(skip, skip + take);
}

/**
 * The paging fields of the answer. A print is one page holding every row (`pageSize` is the cap);
 * one with more rows than the cap is refused rather than cut short.
 */
export function pageInfo(
  query: ReportPaging,
  total: number,
): { page: number; pageSize: number; total: number } {
  if (isPrint(query)) {
    if (total > REPORT_PRINT_LIMIT) throw reportTooLarge(total);
    return { page: 1, pageSize: REPORT_PRINT_LIMIT, total };
  }
  return { page: query.page, pageSize: PAGE_SIZE, total };
}

/** 400 `REPORT_TOO_LARGE`: `details` says how many rows the window has and how many fit. */
export function reportTooLarge(total: number): BadRequestException {
  return new BadRequestException({
    ...errorBody(
      HttpStatus.BAD_REQUEST,
      'REPORT_TOO_LARGE',
      `This report has ${String(total)} rows; a printed report holds at most ${String(REPORT_PRINT_LIMIT)}. Choose a shorter period.`,
    ),
    details: { limit: REPORT_PRINT_LIMIT, total },
  });
}
