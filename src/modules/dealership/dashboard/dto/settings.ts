import { Expose } from 'class-transformer';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';

/**
 * The dashboard's owner-set preferences. Only the monthly purchase target is
 * stored today; more owner preferences live in this same box when they arrive,
 * so the frontend keeps one call.
 */
export class DashboardSettingsResponse {
  /**
   * Monthly purchase target in bags (the business's default unit). `null`
   * when no target has been set; progress UI then stays hidden.
   */
  @Expose() monthlyPurchaseTargetBags!: number | null;
}

/**
 * Update the owner's dashboard preferences. Send `null` for
 * `monthlyPurchaseTargetBags` to clear the target. `0` is refused:
 * "no target" is `null`, not zero, so the progress bar can distinguish
 * "none set" from "everything still to buy".
 */
export class UpdateDashboardSettingsDto {
  /** Whole bags: 1–9,999,999, or `null` to clear. */
  @ValidateIf((_object, value) => value !== null)
  @IsInt({ message: 'monthlyPurchaseTargetBags must be a whole number of bags' })
  @Min(1, { message: 'monthlyPurchaseTargetBags must be at least 1 bag' })
  @Max(9_999_999, { message: 'monthlyPurchaseTargetBags must be at most 9,999,999 bags' })
  monthlyPurchaseTargetBags!: number | null;
}
