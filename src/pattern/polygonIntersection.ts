/**
 * Polygon intersection areas for arbitrary simple polygons.
 *
 * Fabric regions are rectangles and can be clipped with Sutherland–Hodgman
 * directly, but a project cloth is any polygon. Both shapes are triangulated
 * into ears and every triangle pair is clipped against the other (a triangle is
 * convex, so Sutherland–Hodgman is exact); the pairwise areas sum to the exact
 * intersection area of the two outlines.
 */
import type { Vec2 } from '../project/types';

export type Triangle = [Vec2, Vec2, Vec2];

const EPS = 1e-9;
const COINCIDENT = 1e-6;

function cross(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function signedArea(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function samePoint(a: Vec2, b: Vec2): boolean {
  return Math.abs(a.x - b.x) < COINCIDENT && Math.abs(a.y - b.y) < COINCIDENT;
}

function cleanRing(points: readonly Vec2[]): Vec2[] {
  const ring: Vec2[] = [];
  for (const point of points) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) continue;
    const last = ring[ring.length - 1];
    if (last && samePoint(last, point)) continue;
    ring.push({ x: point.x, y: point.y });
  }
  if (ring.length > 1 && samePoint(ring[0]!, ring[ring.length - 1]!)) ring.pop();
  return ring;
}

function withoutCollinear(points: Vec2[]): Vec2[] {
  if (points.length <= 3) return points;
  const out: Vec2[] = [];
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const prev = points[(i + n - 1) % n]!;
    const curr = points[i]!;
    const next = points[(i + 1) % n]!;
    if (Math.abs(cross(prev, curr, next)) < EPS) continue;
    out.push(curr);
  }
  return out.length >= 3 ? out : points;
}

function pointInTriangle(p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  return (
    cross(a, b, p) >= -EPS &&
    cross(b, c, p) >= -EPS &&
    cross(c, a, p) >= -EPS
  );
}

/** Ear-clip a simple polygon into triangles (empty for degenerate shapes). */
export function triangulatePolygon(points: readonly Vec2[]): Triangle[] {
  const cleaned = withoutCollinear(cleanRing(points));
  if (cleaned.length < 3) return [];
  const area = signedArea(cleaned);
  if (Math.abs(area) < EPS) return [];
  const ring = area > 0 ? cleaned : [...cleaned].reverse();
  const indices = ring.map((_, index) => index);
  const triangles: Triangle[] = [];
  let guard = ring.length * ring.length + 8;
  while (indices.length > 3 && guard > 0) {
    guard -= 1;
    let found = false;
    for (let i = 0; i < indices.length; i += 1) {
      const count = indices.length;
      const iPrev = indices[(i + count - 1) % count]!;
      const iCurr = indices[i]!;
      const iNext = indices[(i + 1) % count]!;
      const a = ring[iPrev]!;
      const b = ring[iCurr]!;
      const c = ring[iNext]!;
      if (cross(a, b, c) <= EPS) continue;
      let contains = false;
      for (const idx of indices) {
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        if (pointInTriangle(ring[idx]!, a, b, c)) {
          contains = true;
          break;
        }
      }
      if (contains) continue;
      triangles.push([a, b, c]);
      indices.splice(i, 1);
      found = true;
      break;
    }
    if (!found) break;
  }
  if (indices.length === 3) {
    const a = ring[indices[0]!]!;
    const b = ring[indices[1]!]!;
    const c = ring[indices[2]!]!;
    if (Math.abs(cross(a, b, c)) > EPS) triangles.push([a, b, c]);
  }
  return triangles;
}

function lineCrossing(p: Vec2, q: Vec2, a: Vec2, b: Vec2): Vec2 {
  const d1 = cross(a, b, p);
  const d2 = cross(a, b, q);
  const denominator = d1 - d2;
  const t = Math.abs(denominator) < EPS ? 0 : d1 / denominator;
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

/**
 * The part of `subject` inside the convex polygon `clip` (Sutherland–Hodgman).
 * The subject may be concave; the clip must be convex.
 */
export function clipConvexPolygon(subject: readonly Vec2[], clip: readonly Vec2[]): Vec2[] {
  const clipRing = cleanRing(clip);
  if (subject.length < 3 || clipRing.length < 3) return [];
  const oriented = signedArea(clipRing) >= 0 ? clipRing : [...clipRing].reverse();
  let output = cleanRing(subject);
  for (let i = 0; i < oriented.length && output.length > 0; i += 1) {
    const a = oriented[i]!;
    const b = oriented[(i + 1) % oriented.length]!;
    const input = output;
    output = [];
    let previous = input[input.length - 1]!;
    let previousInside = cross(a, b, previous) >= -EPS;
    for (const current of input) {
      const currentInside = cross(a, b, current) >= -EPS;
      if (currentInside) {
        if (!previousInside) output.push(lineCrossing(previous, current, a, b));
        output.push(current);
      } else if (previousInside) {
        output.push(lineCrossing(previous, current, a, b));
      }
      previous = current;
      previousInside = currentInside;
    }
    output = cleanRing(output);
  }
  return output;
}

function triangleBounds(triangle: Triangle): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  return {
    minX: Math.min(triangle[0].x, triangle[1].x, triangle[2].x),
    minY: Math.min(triangle[0].y, triangle[1].y, triangle[2].y),
    maxX: Math.max(triangle[0].x, triangle[1].x, triangle[2].x),
    maxY: Math.max(triangle[0].y, triangle[1].y, triangle[2].y),
  };
}

export function triangleIntersectionArea(first: Triangle, second: Triangle): number {
  const a = triangleBounds(first);
  const b = triangleBounds(second);
  if (a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY) {
    return 0;
  }
  const clipped = clipConvexPolygon(first, second);
  if (clipped.length < 3) return 0;
  return Math.abs(signedArea(clipped));
}

/** Area shared by two simple polygons. */
export function polygonsIntersectionArea(
  first: readonly Vec2[],
  second: readonly Vec2[],
  firstTriangles?: readonly Triangle[],
  secondTriangles?: readonly Triangle[]
): number {
  if (first.length < 3 || second.length < 3) return 0;
  const boundsA = boundsOfRing(first);
  const boundsB = boundsOfRing(second);
  if (
    boundsA.maxX <= boundsB.minX ||
    boundsB.maxX <= boundsA.minX ||
    boundsA.maxY <= boundsB.minY ||
    boundsB.maxY <= boundsA.minY
  ) {
    return 0;
  }
  const trianglesA = firstTriangles ?? triangulatePolygon(first);
  const trianglesB = secondTriangles ?? triangulatePolygon(second);
  let area = 0;
  for (const a of trianglesA) {
    for (const b of trianglesB) {
      area += triangleIntersectionArea(a, b);
    }
  }
  return area;
}

export function boundsOfRing(points: readonly Vec2[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, minY, maxX, maxY };
}
