import { describe, expect, it } from 'vitest';
import type { FabricRegion, PatternDocument, PatternPiece } from '../project/types';
import {
  applyFabricRegions,
  fabricForPiece,
  fabricModeOf,
  fabricRegionOverlap,
} from './fabricRegions';

function square(id: string, x: number, y: number, size = 10): PatternPiece {
  return {
    id,
    name: id,
    closed: true,
    points: [
      { id: `${id}-a`, anchor: { x, y }, handleIn: null, handleOut: null, handlesParallel: false },
      { id: `${id}-b`, anchor: { x: x + size, y }, handleIn: null, handleOut: null, handlesParallel: false },
      { id: `${id}-c`, anchor: { x: x + size, y: y + size }, handleIn: null, handleOut: null, handlesParallel: false },
      { id: `${id}-d`, anchor: { x, y: y + size }, handleIn: null, handleOut: null, handlesParallel: false },
    ],
  };
}

function region(fabricId: string | null, x: number, y: number, size = 10): FabricRegion {
  return { id: `region-${fabricId ?? 'none'}-${x}-${y}`, x, y, widthCm: size, heightCm: size, fabricId };
}

function pattern(pieces: PatternPiece[], regions: FabricRegion[]): PatternDocument {
  return { id: 'pattern', name: 'Garment', pieces, seams: [], fabricMode: 'regions', fabricRegions: regions };
}

describe('fabric modes', () => {
  it('defaults to one fabric for the garment', () => {
    expect(fabricModeOf({ id: 'p', name: 'P', pieces: [], seams: [] })).toBe('single');
    expect(fabricModeOf(null)).toBe('single');
    expect(fabricModeOf({ id: 'p', name: 'P', pieces: [], seams: [], fabricMode: 'regions' })).toBe(
      'regions'
    );
  });
});

describe('fabric regions', () => {
  it('measures the covered share of a piece', () => {
    const piece = square('front', 0, 0);
    expect(fabricRegionOverlap(piece, region('silk', 5, 0))).toBeCloseTo(0.5, 6);
    expect(fabricRegionOverlap(piece, region('silk', 7.5, 0))).toBeCloseTo(0.25, 6);
    expect(fabricRegionOverlap(piece, region('silk', 20, 20))).toBe(0);
  });

  it('assigns a fabric at half overlap and leaves a piece below half alone', () => {
    const piece = square('front', 0, 0);
    expect(fabricForPiece(piece, [region('silk', 5, 0)])).toBe('silk');
    expect(fabricForPiece(piece, [region('silk', 5.1, 0)])).toBeUndefined();
  });

  it('lets the region drawn on top win when two cover the same piece', () => {
    const piece = square('front', 0, 0);
    expect(fabricForPiece(piece, [region('silk', 0, 0), region('wool', 0, 0)])).toBe('wool');
  });

  it('paints covered pieces and leaves uncovered assignments untouched', () => {
    const garment = pattern(
      [square('front', 0, 0), square('back', 40, 0)],
      [region('silk', 0, 0)]
    );
    garment.pieces[1]!.fabricId = 'wool-charcoal';
    expect(applyFabricRegions(garment)).toBe(1);
    expect(garment.pieces[0]!.fabricId).toBe('silk');
    expect(garment.pieces[1]!.fabricId).toBe('wool-charcoal');
    expect(applyFabricRegions(garment)).toBe(0);
  });
});
