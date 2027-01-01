import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PrintFlag } from '../../reports/report-window';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const QUANTITY_PATTERN = /^\d{1,11}(\.\d{1,3})?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const QUANTITY_MESSAGE = 'must be a quantity like "50" (as a string)';
const DATE_MESSAGE = 'must be a date like "2026-11-18"';

export const MAX_RETURN_LINES = 50;

// ---------------------------------------------------------------------------
// Sales returns
// ---------------------------------------------------------------------------

export class SalesReturnItemDto {
  @IsUUID()
  deliveryItemId!: string;

  @IsString()
  @Matches(QUANTITY_PATTERN, { message: `quantity ${QUANTITY_MESSAGE}` })
  quantity!: string;
}

export class CreateSalesReturnDto {
  @IsUUID()
  deliveryId!: string;

  @IsOptional()
  @IsString()
  @Matches(DATE_PATTERN, { message: `returnDate ${DATE_MESSAGE}` })
  returnDate?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RETURN_LINES)
  @ValidateNested({ each: true })
  @Type(() => SalesReturnItemDto)
  items!: SalesReturnItemDto[];
}

export class SalesReturnListQueryDto {
  @PrintFlag()
  all?: 'true' | 'false';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  deliveryId?: string;

  @IsOptional()
  @IsIn(['active', 'void'])
  status?: 'active' | 'void';
}

export class VoidSalesReturnDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

// ---------------------------------------------------------------------------
// Purchase returns
// ---------------------------------------------------------------------------

export class PurchaseReturnItemDto {
  @IsUUID()
  purchaseItemId!: string;

  @IsString()
  @Matches(QUANTITY_PATTERN, { message: `quantity ${QUANTITY_MESSAGE}` })
  quantity!: string;
}

export class CreatePurchaseReturnDto {
  @IsUUID()
  purchaseId!: string;

  @IsOptional()
  @IsString()
  @Matches(DATE_PATTERN, { message: `returnDate ${DATE_MESSAGE}` })
  returnDate?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RETURN_LINES)
  @ValidateNested({ each: true })
  @Type(() => PurchaseReturnItemDto)
  items!: PurchaseReturnItemDto[];
}

export class PurchaseReturnListQueryDto {
  @PrintFlag()
  all?: 'true' | 'false';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsUUID()
  purchaseId?: string;

  @IsOptional()
  @IsIn(['active', 'void'])
  status?: 'active' | 'void';
}

export class VoidPurchaseReturnDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
