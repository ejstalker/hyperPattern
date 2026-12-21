import { describe, expect, it } from 'vitest';
import {
  clipConvexPolygon,
  polygonsIntersectionArea,
  triangulatePolygon,
} from './polygonIntersection';
import { polygonArea } from './ringDraft';
import type { Vec2 } from '../project/types';

function triangleArea(t: readonly Vec2[]): number {
  return Math.abs(polygonArea(t));
}

describe('polygon triangulation', () => {
  it('covers a concave L-shape exactly with ears', () => {
    const lShape: Vec2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    const triangles = triangulatePolygon(lShape);
    expect(triangles.length).toBe(4);
    const total = triangles.reduce((sum, tri) => sum + triangleArea(tri), 0);
    expect(total).toBeCloseTo(64, 6);
  });

  it('triangulates clockwise polygons the same way', () => {
    const clockwise: Vec2[] = [
      { x: 0, y: 0 },
      { x: 0, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
    ];
    const triangles = triangulatePolygon(clockwise);
    expect(triangles).toHaveLength(2);
    expect(triangles.reduce((sum, tri) => sum + triangleArea(tri), 0)).toBeCloseTo(100, 6);
  });
});

describe('polygon intersection', () => {
  it('clips a square to a convex triangle', () => {
    const square: Vec2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const triangle: Vec2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    const clipped = clipConvexPolygon(square, triangle);
    expect(Math.abs(polygonArea(clipped))).toBeCloseTo(50, 6);
  });

  it('measures overlap between arbitrary polygons, including concave ones', () => {
    const square: Vec2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const half: Vec2[] = [
      { x: 5, y: 0 },
      { x: 15, y: 0 },
      { x: 15, y: 10 },
      { x: 5, y: 10 },
    ];
    expect(polygonsIntersectionArea(square, half)).toBeCloseTo(50, 6);

    const lShape: Vec2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 10 },
      { x: 0, y: 10 },
    ];
    const rightHalf: Vec2[] = [
      { x: 5, y: -1 },
      { x: 12, y: -1 },
      { x: 12, y: 12 },
      { x: 5, y: 12 },
    ];
    // The 5×3 part of the top arm (x 5..10, y 0..3) lies inside the box; the
    // lower arm is entirely left of it.
    expect(polygonsIntersectionArea(lShape, rightHalf)).toBeCloseTo(15, 6);
  });

  it('returns zero for disjoint shapes', () => {
    const a: Vec2[] = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 5 },
      { x: 0, y: 5 },
    ];
    const b = a.map((point) => ({ x: point.x + 20, y: point.y }));
    expect(polygonsIntersectionArea(a, b)).toBe(0);
  });
});
