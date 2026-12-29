import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** `GET territory?active=true|false|all`: the whole tree, every level. */
export class TerritoryTreeQueryDto {
  @IsOptional()
  @IsIn(['true', 'false', 'all'])
  active: 'true' | 'false' | 'all' = 'true';
}

/** Name and order: what every level has. */
class LevelNames {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameBn!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;
}

class LevelPatch {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameBn?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;

  /** Deactivating (or bringing back) needs customer.deactivate and a reason. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class CreateZoneDto extends LevelNames {
  /**
   * "This zone is also the territory": a zone with a single territory. Creates a
   * territory of the same names inside the zone, in the same transaction.
   */
  @IsOptional()
  @IsBoolean()
  alsoTerritory?: boolean;
}

export class UpdateZoneDto extends LevelPatch {}

export class CreateTerritoryDto extends LevelNames {
  /** Optional: a territory may stand without a zone. */
  @IsOptional()
  @IsUUID()
  zoneId?: string;
}

export class UpdateTerritoryDto extends LevelPatch {
  /** null takes the territory out of its zone. */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsUUID()
  zoneId?: string | null;
}

export class CreateRouteDto extends LevelNames {
  @IsUUID()
  areaId!: string;
}

export class UpdateRouteDto extends LevelPatch {
  /** Moving a route to another area: only while no customer is on it. */
  @IsOptional()
  @IsUUID()
  areaId?: string;
}

export class CreateMarketDto extends LevelNames {
  @IsUUID()
  routeId!: string;
}

export class UpdateMarketDto extends LevelPatch {
  /** Moving a market to another route: only while no customer is in it. */
  @IsOptional()
  @IsUUID()
  routeId?: string;
}
