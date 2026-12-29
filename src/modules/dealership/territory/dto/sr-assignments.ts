import { Expose, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PlaceRefResponse, SrRefResponse } from '../../master-data/dto/responses';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** `GET sr-assignments`: newest first, 10 a page. */
export class SrAssignmentListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  /** `open` (default): in charge now; `ended`: history; `all`. */
  @IsOptional()
  @IsIn(['open', 'ended', 'all'])
  status: 'open' | 'ended' | 'all' = 'open';

  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsUUID()
  areaId?: string;

  @IsOptional()
  @IsUUID()
  territoryId?: string;
}

/** Put a salesman in charge of one area or one whole territory (exactly one of the two). */
export class CreateSrAssignmentDto {
  @IsUUID()
  userId!: string;

  @IsOptional()
  @IsUUID()
  areaId?: string;

  @IsOptional()
  @IsUUID()
  territoryId?: string;

  /** Hand over: end the current salesman's assignment of the same area or territory first. */
  @IsOptional()
  @IsBoolean()
  replace?: boolean;
}

export class EndSrAssignmentDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class SrAssignmentResponse {
  @Expose() id!: string;
  @Expose() @Type(() => SrRefResponse) user!: SrRefResponse;
  @Expose() @Type(() => PlaceRefResponse) area!: PlaceRefResponse | null;
  @Expose() @Type(() => PlaceRefResponse) territory!: PlaceRefResponse | null;
  /** Business dates (YYYY-MM-DD). */
  @Expose() startsOn!: string;
  @Expose() endsOn!: string | null;
  @Expose() endReason!: string | null;
  @Expose() createdAt!: string;
}

export class SrAssignmentListResponse {
  @Expose() @Type(() => SrAssignmentResponse) items!: SrAssignmentResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class SalesmanResponse {
  @Expose() id!: string;
  @Expose() name!: string;
}

export class SalesmenResponse {
  @Expose() @Type(() => SalesmanResponse) items!: SalesmanResponse[];
}

/** `GET territory/scope`: every area, or only these (a salesman's). */
export class TerritoryScopeResponse {
  @Expose() all!: boolean;
  @Expose() areaIds!: string[];
}
