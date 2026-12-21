import { describe, expect, it } from 'vitest';
import type {
  ClothAsset,
  ClothFragment,
  FabricRegion,
  PatternDocument,
  PatternPiece,
} from '../project/types';
import {
  applyFabricRegions,
  clothFragmentOverlap,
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

function clothAsset(id: string, fabricId: string | null, size = 10): ClothAsset {
  return {
    id,
    name: id,
    fabricId,
    shape: {
      points: [
        { x: 0, y: 0 },
        { x: size, y: 0 },
        { x: size, y: size },
        { x: 0, y: size },
      ],
      bounds: { x: 0, y: 0, widthCm: size, heightCm: size },
    },
  };
}

function fragment(
  clothId: string,
  x: number,
  y: number,
  widthCm = 10,
  heightCm = 10,
  id = `frag-${clothId}-${x}-${y}`
): ClothFragment {
  return { id, clothId, x, y, widthCm, heightCm };
}

describe('cloth fragments', () => {
  it('measures the share of a piece inside a shaped cloth fragment', () => {
    const piece = square('front', 0, 0);
    const cloth = clothAsset('scrap', 'silk-ivory');
    expect(clothFragmentOverlap(piece, fragment('scrap', 5, 0), cloth)).toBeCloseTo(0.5, 6);
    expect(clothFragmentOverlap(piece, fragment('scrap', 7.5, 0), cloth)).toBeCloseTo(0.25, 6);
    expect(clothFragmentOverlap(piece, fragment('scrap', 20, 20), cloth)).toBe(0);
  });

  it('respects the cloth polygon rather than its bounding box', () => {
    const piece = square('front', 0, 0);
    // A right triangle covering half of its own 10×10 box.
    const cloth: ClothAsset = {
      id: 'triangle',
      name: 'Triangle',
      fabricId: 'silk-ivory',
      shape: {
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 0, y: 10 },
        ],
        bounds: { x: 0, y: 0, widthCm: 10, heightCm: 10 },
      },
    };
    expect(clothFragmentOverlap(piece, fragment('triangle', 0, 0), cloth)).toBeCloseTo(0.5, 6);
  });

  it('writes the cloth fabric and cloth id onto covered pieces', () => {
    const garment: PatternDocument = {
      id: 'pattern',
      name: 'Garment',
      pieces: [square('front', 0, 0), square('back', 40, 0)],
      seams: [],
      fabricMode: 'regions',
      clothFragments: [fragment('scrap', 5, 0)],
    };
    const cloths = [clothAsset('scrap', 'silk-ivory')];
    expect(applyFabricRegions(garment, cloths)).toBe(1);
    expect(garment.pieces[0]!.fabricId).toBe('silk-ivory');
    expect(garment.pieces[0]!.clothId).toBe('scrap');
    expect(garment.pieces[1]!.fabricId).toBeUndefined();
    expect(garment.pieces[1]!.clothId).toBeUndefined();
    expect(applyFabricRegions(garment, cloths)).toBe(0);
  });

  it('lets a fabric region clear a cloth assignment and lets the stronger cover win', () => {
    const garment: PatternDocument = {
      id: 'pattern',
      name: 'Garment',
      pieces: [square('front', 0, 0)],
      seams: [],
      fabricMode: 'regions',
      fabricRegions: [region('wool-charcoal', 0, 0)],
      clothFragments: [fragment('scrap', 0, 0)],
    };
    const cloths = [clothAsset('scrap', 'silk-ivory')];
    // Equal coverage: a cloth fragment is read after regions and wins the tie.
    applyFabricRegions(garment, cloths);
    expect(garment.pieces[0]!.clothId).toBe('scrap');
    expect(garment.pieces[0]!.fabricId).toBe('silk-ivory');

    // A region covering all of it beats a half-covered cloth fragment.
    garment.fabricRegions = [region('wool-charcoal', 0, 0)];
    garment.clothFragments = [fragment('scrap', 5, 0)];
    applyFabricRegions(garment, cloths);
    expect(garment.pieces[0]!.fabricId).toBe('wool-charcoal');
    expect(garment.pieces[0]!.clothId).toBeUndefined();
  });

  it('ignores fragments whose cloth is missing from the project', () => {
    const garment: PatternDocument = {
      id: 'pattern',
      name: 'Garment',
      pieces: [square('front', 0, 0)],
      seams: [],
      fabricMode: 'regions',
      clothFragments: [fragment('missing', 0, 0)],
    };
    expect(applyFabricRegions(garment, [])).toBe(0);
    expect(garment.pieces[0]!.fabricId).toBeUndefined();
  });
});
