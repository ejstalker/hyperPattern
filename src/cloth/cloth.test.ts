import { describe, expect, it, beforeEach } from 'vitest';
import {
  clothFragmentPolygon,
  clothSize,
  createClothAsset,
  createRectClothShape,
  normalizeClothAsset,
  normalizeCloths,
  normalizeClothFragments,
  normalizeClothShape,
  resolveClothMaterial,
  resizeClothShape,
} from './cloth';
import { DEFAULT_FABRIC_LIBRARY, FabricLibrary } from '../fabrics/library';
import type { ClothAsset } from '../project/types';

describe('cloth shapes', () => {
  it('starts as a rectangle with a matching bounding box', () => {
    const shape = createRectClothShape(50, 40);
    expect(shape.points).toHaveLength(4);
    expect(shape.bounds).toEqual({ x: 0, y: 0, widthCm: 50, heightCm: 40 });
  });

  it('derives the bounding box from an arbitrary polygon and cleans duplicate points', () => {
    const shape = normalizeClothShape({
      points: [
        { x: 10, y: 20 },
        { x: 30, y: 10 },
        { x: 45, y: 35 },
        { x: 20, y: 55 },
        { x: 10, y: 20 },
      ],
    });
    expect(shape.points).toHaveLength(4);
    expect(shape.bounds).toEqual({ x: 10, y: 10, widthCm: 35, heightCm: 45 });
  });

  it('falls back to a rectangle when a stored shape is unusable', () => {
    const fromBounds = normalizeClothShape({ points: [], bbox: { width: 24, height: 12 } });
    expect(fromBounds.points).toHaveLength(4);
    expect(fromBounds.bounds).toEqual({ x: 0, y: 0, widthCm: 24, heightCm: 12 });
    const fallback = normalizeClothShape(null);
    expect(fallback.bounds.widthCm).toBeGreaterThan(0);
    expect(fallback.bounds.heightCm).toBeGreaterThan(0);
  });

  it('scales a polygon into a new bounding box', () => {
    const shape = normalizeClothShape({
      points: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 10, y: 10 },
      ],
    });
    const resized = resizeClothShape(shape, 40, 30);
    expect(resized.bounds).toEqual({ x: 0, y: 0, widthCm: 40, heightCm: 30 });
    expect(resized.points[1]).toEqual({ x: 40, y: 0 });
    expect(resized.points[2]).toEqual({ x: 20, y: 30 });
  });
});

describe('cloth assets', () => {
  beforeEach(() => localStorage.clear());

  it('creates and normalizes project cloth assets', () => {
    const cloth = createClothAsset('Blue scrap', {
      id: 'cloth_a',
      fabricId: 'silk-ivory',
      albedoImage: 'data:image/png;base64,AAAA',
      albedoImageName: 'blue.png',
    });
    expect(cloth.name).toBe('Blue scrap');
    expect(cloth.fabricId).toBe('silk-ivory');
    expect(cloth.albedoImageName).toBe('blue.png');

    const normalized = normalizeClothAsset({
      id: cloth.id,
      name: cloth.name,
      fabricId: cloth.fabricId,
      albedoImage: cloth.albedoImage,
      shape: cloth.shape,
    });
    expect(normalized?.id).toBe('cloth_a');
    expect(normalized?.shape.bounds).toEqual(cloth.shape.bounds);
    expect(normalizeCloths([cloth, cloth, null])).toHaveLength(1);
  });

  it('resolves the fabric colour/PBR with a custom albedo override', () => {
    const library = new FabricLibrary(DEFAULT_FABRIC_LIBRARY);
    const cloth = createClothAsset('Scrap', {
      id: 'c1',
      fabricId: 'silk-ivory',
      albedoImage: 'data:image/png;base64,CUSTOM',
      albedoImageName: 'custom.png',
    });
    const material = resolveClothMaterial(cloth, library);
    expect(material.color).toEqual(library.variantById('silk-ivory')!.color);
    expect(material.roughness).toBe(library.variantById('silk-ivory')!.roughness);
    expect(material.albedoImage).toBe('data:image/png;base64,CUSTOM');
    expect(material.albedoImageName).toBe('custom.png');
  });

  it('maps a cloth polygon into a fragment box in pattern centimetres', () => {
    const cloth: ClothAsset = {
      id: 'c1',
      name: 'Diamond',
      fabricId: null,
      shape: {
        points: [
          { x: 0, y: 10 },
          { x: 10, y: 0 },
          { x: 20, y: 10 },
          { x: 10, y: 20 },
        ],
        bounds: { x: 0, y: 0, widthCm: 20, heightCm: 20 },
      },
    };
    const polygon = clothFragmentPolygon(
      { id: 'f1', clothId: 'c1', x: 5, y: 7, widthCm: 40, heightCm: 10 },
      cloth
    );
    expect(polygon).toEqual([
      { x: 5, y: 12 },
      { x: 25, y: 7 },
      { x: 45, y: 12 },
      { x: 25, y: 17 },
    ]);
    expect(clothSize(cloth)).toEqual({ widthCm: 20, heightCm: 20 });
  });

  it('normalizes cloth fragments and drops unreadable boxes', () => {
    const fragments = normalizeClothFragments([
      { id: 'f1', clothId: 'c1', x: 1, y: 2, widthCm: 30, heightCm: 20 },
      { id: 'bad', clothId: '', x: 1, y: 2, widthCm: 3, heightCm: 4 },
      { id: 'zero', clothId: 'c1', x: 0, y: 0, widthCm: 0, heightCm: 4 },
    ]);
    expect(fragments).toEqual([
      { id: 'f1', clothId: 'c1', x: 1, y: 2, widthCm: 30, heightCm: 20 },
    ]);
  });
});
