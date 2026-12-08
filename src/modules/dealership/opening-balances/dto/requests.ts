import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { MONEY_PATTERN } from '../../../../core/common/money';
import { QUANTITY_PATTERN } from '../../purchases/dto/requests';
import { ReasonDto } from '../../expenses/dto/requests';
import { MAX_FISCAL_YEAR, MIN_FISCAL_YEAR } from '../../fiscal-period';

const MONEY_MESSAGE = 'must be an amount like "570" or "570.50" (as a string)';
const QUANTITY_MESSAGE = 'must be a quantity like "500" or "500.250" (as a string)';

export class OpeningBalanceListQueryDto {
  /** July of this year to June of the next one. Omitted means every year. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_FISCAL_YEAR)
  @Max(MAX_FISCAL_YEAR)
  fiscalYear?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}

export class CreateOpeningBalanceDto {
  /** 2024 means July 2024 - June 2025. */
  @Type(() => Number)
  @IsInt()
  @Min(MIN_FISCAL_YEAR)
  @Max(MAX_FISCAL_YEAR)
  fiscalYear!: number;

  /** Calendar month 1-12; 7-12 are of the fiscal year, 1-6 of the year after. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `purchaseAmount ${MONEY_MESSAGE}` })
  purchaseAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(QUANTITY_PATTERN, { message: `purchaseQuantity ${QUANTITY_MESSAGE}` })
  purchaseQuantity?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `salesAmount ${MONEY_MESSAGE}` })
  salesAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(QUANTITY_PATTERN, { message: `salesQuantity ${QUANTITY_MESSAGE}` })
  salesQuantity?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `commissionAmount ${MONEY_MESSAGE}` })
  commissionAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `expenseAmount ${MONEY_MESSAGE}` })
  expenseAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `dueAmount ${MONEY_MESSAGE}` })
  dueAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `collectionAmount ${MONEY_MESSAGE}` })
  collectionAmount?: string;
}

/**
 * A correction. The month itself cannot move (nothing is deleted here): the
 * owner zeroes the wrong month and enters the right one. `reason` is required,
 * like every other money correction.
 */
export class UpdateOpeningBalanceDto extends ReasonDto {
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `purchaseAmount ${MONEY_MESSAGE}` })
  purchaseAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(QUANTITY_PATTERN, { message: `purchaseQuantity ${QUANTITY_MESSAGE}` })
  purchaseQuantity?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `salesAmount ${MONEY_MESSAGE}` })
  salesAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(QUANTITY_PATTERN, { message: `salesQuantity ${QUANTITY_MESSAGE}` })
  salesQuantity?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `commissionAmount ${MONEY_MESSAGE}` })
  commissionAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `expenseAmount ${MONEY_MESSAGE}` })
  expenseAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `dueAmount ${MONEY_MESSAGE}` })
  dueAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `collectionAmount ${MONEY_MESSAGE}` })
  collectionAmount?: string;
}
