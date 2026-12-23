import { describe, expect, it } from 'vitest';
import {
  EMPTY_LETTERHEAD,
  MAX_LETTERHEAD_PHONES,
  isEmptyLetterhead,
  readLetterhead,
} from './letterhead';

describe('readLetterhead', () => {
  it('reads every line and the phone list out of a business config', () => {
    const head = readLetterhead({
      units: [],
      letterhead: {
        tradeNameEn: 'M/S Example Enterprise',
        tradeNameBn: 'এম/এস এক্সাম্পল এন্টারপ্রাইজ',
        proprietorEn: 'A. Proprietor',
        proprietorBn: 'এ. স্বত্বাধিকারী',
        taglineEn: 'All kinds of rod',
        taglineBn: 'সব ধরনের রড',
        distributorEn: 'Exclusive Distributor: Example Cement Co.',
        distributorBn: 'এক্সক্লুসিভ ডিস্ট্রিবিউটর: এক্সাম্পল সিমেন্ট কোং',
        addressEn: '1/1, Example Road, Example Town',
        addressBn: '১/১, এক্সাম্পল রোড, এক্সাম্পল টাউন',
        phones: ['01700000000', '01800000000'],
      },
    });
    expect(head.tradeNameEn).toBe('M/S Example Enterprise');
    expect(head.proprietorBn).toBe('এ. স্বত্বাধিকারী');
    expect(head.addressEn).toBe('1/1, Example Road, Example Town');
    expect(head.phones).toEqual(['01700000000', '01800000000']);
    expect(isEmptyLetterhead(head)).toBe(false);
  });

  it('is the empty head when the business has no letterhead at all', () => {
    expect(readLetterhead({ units: [] })).toEqual(EMPTY_LETTERHEAD);
    expect(isEmptyLetterhead(readLetterhead({ units: [] }))).toBe(true);
  });

  it('survives a config of the wrong shape instead of throwing', () => {
    for (const config of [
      null,
      undefined,
      'text',
      42,
      [],
      { letterhead: 'text' },
      { letterhead: [] },
    ]) {
      expect(readLetterhead(config)).toEqual(EMPTY_LETTERHEAD);
    }
  });

  it('trims lines, drops blank ones, and keeps a half-filled head', () => {
    const head = readLetterhead({
      letterhead: {
        tradeNameEn: '  M/S Example  ',
        proprietorEn: '   ',
        phones: [' 0171 ', '', 7],
      },
    });
    expect(head.tradeNameEn).toBe('M/S Example');
    expect(head.proprietorEn).toBeNull();
    expect(head.phones).toEqual(['0171']);
    expect(isEmptyLetterhead(head)).toBe(false);
  });

  it('keeps at most five phone numbers', () => {
    const head = readLetterhead({
      letterhead: { phones: ['1', '2', '3', '4', '5', '6', '7'] },
    });
    expect(head.phones).toHaveLength(MAX_LETTERHEAD_PHONES);
    expect(head.phones).toEqual(['1', '2', '3', '4', '5']);
  });
});
