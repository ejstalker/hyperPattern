import { describe, expect, it } from 'vitest';
import { fitFabricQuickOptions } from './palette';

describe('fabric quick row', () => {
  it('shows every option when they all fit and there are four or fewer', () => {
    expect(fitFabricQuickOptions([50, 80, 90], 500, 60)).toEqual({
      count: 3,
      showMore: false,
    });
  });

  it('caps the row at four options and folds the rest into More', () => {
    expect(fitFabricQuickOptions([10, 10, 10, 10, 10, 10], 1000, 60)).toEqual({
      count: 4,
      showMore: true,
    });
  });

  it('drops quick options until the row and More fit', () => {
    expect(fitFabricQuickOptions([120, 120, 120, 120, 120, 120], 400, 60)).toEqual({
      count: 2,
      showMore: true,
    });
  });

  it('falls back to More alone when no quick option fits', () => {
    expect(fitFabricQuickOptions([400], 200, 60)).toEqual({
      count: 0,
      showMore: true,
    });
  });
});
