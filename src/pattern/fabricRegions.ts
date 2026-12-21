/**
 * Fabric pieces drawn over a pattern.
 *
 * A region is a rectangle in the pattern's own centimetres. In `regions` mode a
 * piece wears the fabric of the region covering at least half of its cloth; the
 * piece keeps a plain `fabricId`, so meshing, draping and export need no special
 * case for how that fabric was chosen. Cloth fragments add shaped pieces from
 * the project's cloth assets, which can also supply a custom albedo texture.
 */
import type {
  ClothAsset,
  ClothFragment,
  FabricAssignmentMode,
  FabricRegion,
  PatternDocument,
  PatternPiece,
  Vec2,
} from '../project/types';
import { clothFragmentPolygon, pieceCanTakeClothFragment } from '../cloth/cloth';
import { pieceToPolyline } from './geometry';
import { polygonsIntersectionArea, triangulatePolygon } from './polygonIntersection';
import { polygonArea } from './ringDraft';

/** How much of a piece must lie inside a region before it wears its fabric. */
export const FABRIC_REGION_MIN_OVERLAP = 0.5;

export function fabricModeOf(
  pattern: PatternDocument | null | undefined
): FabricAssignmentMode {
  return pattern?.fabricMode === 'piece' || pattern?.fabricMode === 'regions'
    ? pattern.fabricMode
    : 'single';
}

/** The fabric every one of these pieces shares; undefined when they differ. */
export function commonFabricId(
  pieces: readonly { fabricId?: string }[]
): string | null | undefined {
  if (pieces.length === 0) return undefined;
  const first = pieces[0]?.fabricId ?? null;
  return pieces.every((piece) => (piece.fabricId ?? null) === first) ? first : undefined;
}

/** Repair regions read from a document that may have been edited by hand. */
export function normalizeFabricRegions(value: unknown): FabricRegion[] {
  if (!Array.isArray(value)) return [];
  const regions: FabricRegion[] = [];
  value.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const raw = entry as Partial<FabricRegion>;
    const x = Number(raw.x);
    const y = Number(raw.y);
    const widthCm = Number(raw.widthCm);
    const heightCm = Number(raw.heightCm);
    if (![x, y, widthCm, heightCm].every((number) => Number.isFinite(number))) return;
    if (widthCm <= 0 || heightCm <= 0) return;
    regions.push({
      id:
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id
          : `fabric-region-${index + 1}`,
      x,
      y,
      widthCm,
      heightCm,
      fabricId:
        typeof raw.fabricId === 'string' && raw.fabricId.trim()
          ? raw.fabricId
          : null,
    });
  });
  return regions;
}

/** How much of a piece's cloth lies inside a region, 0..1. */
export function fabricRegionOverlap(
  piece: PatternPiece,
  region: FabricRegion
): number {
  if (!piece.closed || piece.points.length < 3) return 0;
  if (!(region.widthCm > 0) || !(region.heightCm > 0)) return 0;
  const outline = pieceToPolyline(piece.points, true);
  const outlineArea = Math.abs(polygonArea(outline));
  if (!(outlineArea > 0)) return 0;

  const holes = (piece.holes ?? []).map((ring) => pieceToPolyline(ring, true));
  const holeArea = holes.reduce((sum, ring) => sum + Math.abs(polygonArea(ring)), 0);
  const clothArea = Math.max(0, outlineArea - holeArea);
  if (!(clothArea > 0)) return 0;

  const box = {
    x0: region.x,
    y0: region.y,
    x1: region.x + region.widthCm,
    y1: region.y + region.heightCm,
  };
  const inside = Math.abs(polygonArea(clipToBox(outline, box)));
  const holesInside = holes.reduce(
    (sum, ring) => sum + Math.abs(polygonArea(clipToBox(ring, box))),
    0
  );
  return Math.min(1, Math.max(0, (inside - holesInside) / clothArea));
}

/**
 * The fabric a piece should wear, from the regions that cover at least half of it.
 * `undefined` means no region covers it, so its existing assignment is untouched;
 * `null` means a covering region carries no fabric and clears it.
 */
export function fabricForPiece(
  piece: PatternPiece,
  regions: readonly FabricRegion[]
): string | null | undefined {
  let best = FABRIC_REGION_MIN_OVERLAP;
  let covered = false;
  let fabricId: string | null = null;
  for (const region of regions) {
    const overlap = fabricRegionOverlap(piece, region);
    // A later region is drawn on top, so it wins a tie.
    if (overlap >= best) {
      best = overlap;
      covered = true;
      fabricId = region.fabricId;
    }
  }
  return covered ? fabricId : undefined;
}

/** How much of a piece's cloth lies inside a project cloth fragment, 0..1. */
export function clothFragmentOverlap(
  piece: PatternPiece,
  fragment: ClothFragment,
  cloth: ClothAsset
): number {
  if (!pieceCanTakeClothFragment(piece)) return 0;
  if (!(fragment.widthCm > 0) || !(fragment.heightCm > 0)) return 0;
  const fragmentPolygon = clothFragmentPolygon(fragment, cloth);
  if (fragmentPolygon.length < 3) return 0;
  const fragmentTriangles = triangulatePolygon(fragmentPolygon);
  if (fragmentTriangles.length === 0) return 0;

  const outline = pieceToPolyline(piece.points, true);
  const outlineArea = Math.abs(polygonArea(outline));
  if (!(outlineArea > 0)) return 0;
  const holes = (piece.holes ?? []).map((ring) => pieceToPolyline(ring, true));
  const holeArea = holes.reduce((sum, ring) => sum + Math.abs(polygonArea(ring)), 0);
  const clothArea = Math.max(0, outlineArea - holeArea);
  if (!(clothArea > 0)) return 0;

  const inside = polygonsIntersectionArea(outline, fragmentPolygon, undefined, fragmentTriangles);
  const holesInside = holes.reduce(
    (sum, ring) => sum + polygonsIntersectionArea(ring, fragmentPolygon, undefined, fragmentTriangles),
    0
  );
  return Math.min(1, Math.max(0, (inside - holesInside) / clothArea));
}

export type PieceFabricAssignment = {
  fabricId: string | null;
  clothId: string | null;
};

/**
 * The assignment a piece should get from the regions and cloth fragments that
 * cover at least half of it. `undefined` means nothing covers it, so its
 * existing assignment is left alone.
 */
export function fabricAssignmentForPiece(
  piece: PatternPiece,
  pattern: Pick<PatternDocument, 'fabricRegions' | 'clothFragments'>,
  cloths: readonly ClothAsset[]
): PieceFabricAssignment | undefined {
  const regions = pattern.fabricRegions ?? [];
  const fragments = pattern.clothFragments ?? [];
  let best = FABRIC_REGION_MIN_OVERLAP;
  let covered = false;
  let assignment: PieceFabricAssignment = { fabricId: null, clothId: null };
  for (const region of regions) {
    const overlap = fabricRegionOverlap(piece, region);
    // A later item is drawn on top, so it wins a tie.
    if (overlap >= best) {
      best = overlap;
      covered = true;
      assignment = { fabricId: region.fabricId, clothId: null };
    }
  }
  for (const fragment of fragments) {
    const cloth = cloths.find((entry) => entry.id === fragment.clothId);
    if (!cloth) continue;
    const overlap = clothFragmentOverlap(piece, fragment, cloth);
    if (overlap >= best) {
      best = overlap;
      covered = true;
      assignment = { fabricId: cloth.fabricId, clothId: cloth.id };
    }
  }
  return covered ? assignment : undefined;
}

/**
 * Write the regions' and cloth fragments' assignments onto the pieces they
 * cover.
 *
 * A rectangle or fragment only paints what lies under it: pieces nothing covers
 * keep whatever fabric they already had, so switching to this mode (or drawing
 * a rectangle somewhere else) cannot wipe assignments made another way. Returns
 * how many pieces changed.
 */
export function applyFabricRegions(
  pattern: PatternDocument,
  cloths: readonly ClothAsset[] = []
): number {
  let changed = 0;
  for (const piece of pattern.pieces) {
    const next = fabricAssignmentForPiece(piece, pattern, cloths);
    if (next === undefined) continue;
    if (
      (piece.fabricId ?? null) === next.fabricId &&
      (piece.clothId ?? null) === next.clothId
    ) {
      continue;
    }
    if (next.fabricId) piece.fabricId = next.fabricId;
    else delete piece.fabricId;
    if (next.clothId) piece.clothId = next.clothId;
    else delete piece.clothId;
    changed++;
  }
  return changed;
}

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Sutherland–Hodgman: the part of a polygon inside an axis-aligned box. */
function clipToBox(poly: readonly Vec2[], box: Box): Vec2[] {
  let out: Vec2[] = [...poly];
  out = clipHalfPlane(
    out,
    (point) => point.x >= box.x0,
    (a, b) => intersectAtX(a, b, box.x0)
  );
  out = clipHalfPlane(
    out,
    (point) => point.x <= box.x1,
    (a, b) => intersectAtX(a, b, box.x1)
  );
  out = clipHalfPlane(
    out,
    (point) => point.y >= box.y0,
    (a, b) => intersectAtY(a, b, box.y0)
  );
  out = clipHalfPlane(
    out,
    (point) => point.y <= box.y1,
    (a, b) => intersectAtY(a, b, box.y1)
  );
  return out;
}

function clipHalfPlane(
  poly: readonly Vec2[],
  inside: (point: Vec2) => boolean,
  intersect: (a: Vec2, b: Vec2) => Vec2
): Vec2[] {
  if (poly.length === 0) return [];
  const out: Vec2[] = [];
  let previous = poly[poly.length - 1]!;
  let previousInside = inside(previous);
  for (const current of poly) {
    const currentInside = inside(current);
    if (currentInside) {
      if (!previousInside) out.push(intersect(previous, current));
      out.push(current);
    } else if (previousInside) {
      out.push(intersect(previous, current));
    }
    previous = current;
    previousInside = currentInside;
  }
  return out;
}

function intersectAtX(a: Vec2, b: Vec2, x: number): Vec2 {
  const t = (x - a.x) / (b.x - a.x || Number.EPSILON);
  return { x, y: a.y + (b.y - a.y) * t };
}

function intersectAtY(a: Vec2, b: Vec2, y: number): Vec2 {
  const t = (y - a.y) / (b.y - a.y || Number.EPSILON);
  return { x: a.x + (b.x - a.x) * t, y };
}
