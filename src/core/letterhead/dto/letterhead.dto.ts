import { Expose, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { MAX_LETTERHEAD_PHONES } from '../letterhead';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** One line of the head: text up to `max` characters, or `null`/`""` to clear it. */
function Line(max = 160): PropertyDecorator {
  return function apply(target: object, key: string | symbol): void {
    IsOptional()(target, key);
    ValidateIf((_object, value) => value !== null)(target, key);
    Transform(trim)(target, key);
    IsString()(target, key);
    MaxLength(max)(target, key);
  };
}

/** What the business prints at the head of its documents. Every field may be `null`. */
export class LetterheadResponse {
  @Expose() tradeNameEn!: string | null;
  @Expose() tradeNameBn!: string | null;
  @Expose() proprietorEn!: string | null;
  @Expose() proprietorBn!: string | null;
  @Expose() taglineEn!: string | null;
  @Expose() taglineBn!: string | null;
  @Expose() distributorEn!: string | null;
  @Expose() distributorBn!: string | null;
  @Expose() addressEn!: string | null;
  @Expose() addressBn!: string | null;
  @Expose() phones!: string[];
}

/**
 * Replaces the whole head (`PUT`): what the body leaves out is cleared, so the printed
 * head is always exactly what the form showed. An empty body clears the head entirely
 * and documents fall back to the business's own name.
 */
export class UpdateLetterheadDto {
  @Line() tradeNameEn?: string | null;
  @Line() tradeNameBn?: string | null;
  @Line() proprietorEn?: string | null;
  @Line() proprietorBn?: string | null;
  @Line() taglineEn?: string | null;
  @Line() taglineBn?: string | null;
  @Line() distributorEn?: string | null;
  @Line() distributorBn?: string | null;
  @Line(200) addressEn?: string | null;
  @Line(200) addressBn?: string | null;

  /** Contact numbers as they should print, up to five; blank entries are dropped. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_LETTERHEAD_PHONES)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  @Transform(({ value }: { value: unknown }): unknown =>
    Array.isArray(value)
      ? (value as unknown[]).map((item) => (typeof item === 'string' ? item.trim() : item))
      : value,
  )
  phones?: string[];
}
