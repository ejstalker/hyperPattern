/**
 * Project cloth assets.
 *
 * A cloth is a physical piece of fabric available to a project: a closed
 * polygon outline with a bounding box, cut from a studio fabric and optionally
 * carrying its own albedo texture. Canvas cloth nodes preview the asset and
 * pattern containers place copies of it over their work as cloth fragments.
 */
import type {
  ClothAsset,
  ClothFragment,
  ClothShape,
  PatternPiece,
  Vec2,
} from '../project/types';
import type { FabricLibrary } from '../fabrics/library';
import { boundsOf } from '../pattern/geometry';
import { linearToHex, type MaterialParams } from '../render/materials';

export const DEFAULT_CLOTH_WIDTH_CM = 50;
export const DEFAULT_CLOTH_HEIGHT_CM = 40;
export const MIN_CLOTH_DIMENSION_CM = 1;
export const MIN_CLOTH_POINTS = 3;

let _clothSeq = 0;

/** A fresh id for a project cloth asset, independent of the project codecs. */
export function newClothId(prefix = 'cloth'): string {
  _clothSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${_clothSeq.toString(36)}`;
}

function finiteNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function positiveNumber(value: unknown, fallback: number): number {
  const number = finiteNumber(value);
  return number !== null && number > 0 ? number : fallback;
}

function clonePoints(points: readonly Vec2[]): Vec2[] {
  return points.map((point) => ({ x: point.x, y: point.y }));
}

function cleanPolygonPoints(raw: readonly Vec2[]): Vec2[] {
  const points: Vec2[] = [];
  for (const point of raw) {
    const x = finiteNumber(point?.x);
    const y = finiteNumber(point?.y);
    if (x === null || y === null) continue;
    const last = points[points.length - 1];
    if (last && Math.abs(last.x - x) < 1e-6 && Math.abs(last.y - y) < 1e-6) continue;
    points.push({ x, y });
  }
  if (points.length > 1) {
    const first = points[0]!;
    const last = points[points.length - 1]!;
    if (Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) {
      points.pop();
    }
  }
  return points;
}

/** Bounding box of a polygon, in its own centimetres. */
export function clothShapeBounds(points: readonly Vec2[]): ClothShape['bounds'] {
  const box = boundsOf([...points]);
  return {
    x: box.min.x,
    y: box.min.y,
    widthCm: Math.max(0, box.max.x - box.min.x),
    heightCm: Math.max(0, box.max.y - box.min.y),
  };
}

/** A rectangular cloth shape, the polygon a new cloth starts with. */
export function createRectClothShape(
  widthCm = DEFAULT_CLOTH_WIDTH_CM,
  heightCm = DEFAULT_CLOTH_HEIGHT_CM
): ClothShape {
  const width = Math.max(MIN_CLOTH_DIMENSION_CM, positiveNumber(widthCm, DEFAULT_CLOTH_WIDTH_CM));
  const height = Math.max(
    MIN_CLOTH_DIMENSION_CM,
    positiveNumber(heightCm, DEFAULT_CLOTH_HEIGHT_CM)
  );
  return {
    points: [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ],
    bounds: { x: 0, y: 0, widthCm: width, heightCm: height },
  };
}

function boundsFromUnknown(value: unknown): ClothShape['bounds'] | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const width = finiteNumber(raw.widthCm ?? raw.width);
  const height = finiteNumber(raw.heightCm ?? raw.height);
  if (width === null || height === null || width <= 0 || height <= 0) return null;
  return {
    x: finiteNumber(raw.x) ?? 0,
    y: finiteNumber(raw.y) ?? 0,
    widthCm: width,
    heightCm: height,
  };
}

function shapeFromRaw(value: unknown, fallback?: ClothShape): ClothShape {
  if (Array.isArray(value)) {
    const points = cleanPolygonPoints(value as Vec2[]);
    if (points.length >= MIN_CLOTH_POINTS) {
      const bounds = clothShapeBounds(points);
      if (bounds.widthCm > 0 && bounds.heightCm > 0) return { points, bounds };
    }
  }
  if (value && typeof value === 'object') {
    const raw = value as Record<string, unknown>;
    const rawPoints = Array.isArray(raw.points)
      ? (raw.points as Vec2[])
      : Array.isArray(raw.polygon)
        ? (raw.polygon as Vec2[])
        : null;
    if (rawPoints) {
      const points = cleanPolygonPoints(rawPoints);
      if (points.length >= MIN_CLOTH_POINTS) {
        const bounds = clothShapeBounds(points);
        if (bounds.widthCm > 0 && bounds.heightCm > 0) return { points, bounds };
      }
    }
    const box = boundsFromUnknown(raw.bounds) ?? boundsFromUnknown(raw.bbox);
    if (box) {
      const shape = createRectClothShape(box.widthCm, box.heightCm);
      shape.bounds.x = box.x;
      shape.bounds.y = box.y;
      shape.points = shape.points.map((point) => ({ x: point.x + box.x, y: point.y + box.y }));
      return shape;
    }
  }
  return fallback
    ? { points: clonePoints(fallback.points), bounds: { ...fallback.bounds } }
    : createRectClothShape();
}

/** Repair a shape read from a document: finite points, a matching bounding box. */
export function normalizeClothShape(value: unknown, fallback?: ClothShape): ClothShape {
  return shapeFromRaw(value, fallback);
}

/** Resize a shape's bounding box to exact dimensions, scaling its polygon with it. */
export function resizeClothShape(shape: ClothShape, widthCm: number, heightCm: number): ClothShape {
  const width = Math.max(MIN_CLOTH_DIMENSION_CM, positiveNumber(widthCm, shape.bounds.widthCm));
  const height = Math.max(MIN_CLOTH_DIMENSION_CM, positiveNumber(heightCm, shape.bounds.heightCm));
  const sx = shape.bounds.widthCm > 0 ? width / shape.bounds.widthCm : 1;
  const sy = shape.bounds.heightCm > 0 ? height / shape.bounds.heightCm : 1;
  const points = shape.points.map((point) => ({
    x: (point.x - shape.bounds.x) * sx,
    y: (point.y - shape.bounds.y) * sy,
  }));
  return {
    points,
    bounds: { x: 0, y: 0, widthCm: width, heightCm: height },
  };
}

/** The outline points of a cloth in its own centimetres. */
export function clothPolygon(cloth: ClothAsset): Vec2[] {
  return cloth.shape.points.map((point) => ({ x: point.x, y: point.y }));
}

/** The cloth's bounding box size in centimetres. */
export function clothSize(cloth: ClothAsset): { widthCm: number; heightCm: number } {
  return { widthCm: cloth.shape.bounds.widthCm, heightCm: cloth.shape.bounds.heightCm };
}

/** The polygon a cloth fragment covers, in pattern centimetres. */
export function clothFragmentPolygon(fragment: ClothFragment, cloth: ClothAsset): Vec2[] {
  const box = cloth.shape.bounds;
  const sx = box.widthCm > 0 ? fragment.widthCm / box.widthCm : 1;
  const sy = box.heightCm > 0 ? fragment.heightCm / box.heightCm : 1;
  return cloth.shape.points.map((point) => ({
    x: fragment.x + (point.x - box.x) * sx,
    y: fragment.y + (point.y - box.y) * sy,
  }));
}

/** Construct a new cloth asset, a rectangle unless a shape is given. */
export function createClothAsset(
  name = 'Cloth',
  options: {
    id?: string;
    fabricId?: string | null;
    albedoImage?: string;
    albedoImageName?: string;
    shape?: ClothShape;
  } = {}
): ClothAsset {
  const asset: ClothAsset = {
    id: options.id ?? newClothId(),
    name: name.trim() || 'Cloth',
    fabricId: options.fabricId ?? null,
    shape: options.shape ? normalizeClothShape(options.shape) : createRectClothShape(),
  };
  if (options.albedoImage) {
    asset.albedoImage = options.albedoImage;
    if (options.albedoImageName) asset.albedoImageName = options.albedoImageName;
  }
  return asset;
}

/** Repair a cloth asset read from a project document. */
export function normalizeClothAsset(value: unknown, index = 0): ClothAsset | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<ClothAsset>;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : `cloth_${index + 1}`;
  const name =
    typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `Cloth ${index + 1}`;
  const asset: ClothAsset = {
    id,
    name,
    fabricId:
      typeof raw.fabricId === 'string' && raw.fabricId.trim() ? raw.fabricId.trim() : null,
    shape: normalizeClothShape(raw.shape),
  };
  if (typeof raw.albedoImage === 'string' && raw.albedoImage.length > 0) {
    asset.albedoImage = raw.albedoImage;
    if (typeof raw.albedoImageName === 'string' && raw.albedoImageName.length > 0) {
      asset.albedoImageName = raw.albedoImageName;
    }
  }
  return asset;
}

export function normalizeCloths(value: unknown): ClothAsset[] {
  if (!Array.isArray(value)) return [];
  const cloths: ClothAsset[] = [];
  const seen = new Set<string>();
  value.forEach((entry, index) => {
    const cloth = normalizeClothAsset(entry, index);
    if (!cloth || seen.has(cloth.id)) return;
    seen.add(cloth.id);
    cloths.push(cloth);
  });
  return cloths;
}

/** Repair cloth fragments read from a pattern document. */
export function normalizeClothFragments(value: unknown): ClothFragment[] {
  if (!Array.isArray(value)) return [];
  const fragments: ClothFragment[] = [];
  value.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const raw = entry as Partial<ClothFragment>;
    if (typeof raw.clothId !== 'string' || !raw.clothId.trim()) return;
    const x = finiteNumber(raw.x);
    const y = finiteNumber(raw.y);
    const widthCm = finiteNumber(raw.widthCm);
    const heightCm = finiteNumber(raw.heightCm);
    if (x === null || y === null) return;
    if (widthCm === null || heightCm === null || widthCm <= 0 || heightCm <= 0) return;
    fragments.push({
      id:
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id
          : `cloth-fragment-${index + 1}`,
      clothId: raw.clothId.trim(),
      x,
      y,
      widthCm,
      heightCm,
    });
  });
  return fragments;
}

/** The look a cloth renders with: its fabric's colour/PBR plus any custom texture. */
export function resolveClothMaterial(
  cloth: ClothAsset | null | undefined,
  library: FabricLibrary | null | undefined
): MaterialParams {
  const variant = library?.variantById(cloth?.fabricId) ?? null;
  const material: MaterialParams = variant
    ? {
        color: [variant.color[0], variant.color[1], variant.color[2]],
        roughness: variant.roughness,
        metallic: variant.metallic,
        ...(variant.albedoImage
          ? { albedoImage: variant.albedoImage, albedoImageName: variant.albedoImageName }
          : {}),
      }
    : { color: [0.72, 0.69, 0.64], roughness: 0.8, metallic: 0 };
  if (cloth?.albedoImage) {
    material.albedoImage = cloth.albedoImage;
    material.albedoImageName = cloth.albedoImageName;
  }
  return material;
}

/** The colour a cloth's preview and fragment overlay use, as sRGB hex. */
export function clothColorHex(
  cloth: ClothAsset | null | undefined,
  library: FabricLibrary | null | undefined
): string {
  return linearToHex(resolveClothMaterial(cloth, library).color);
}

/** The fabric variant's label for a cloth, e.g. "Wool · Charcoal wool". */
export function clothFabricLabel(
  cloth: ClothAsset | null | undefined,
  library: FabricLibrary | null | undefined
): string {
  const variant = library?.variantById(cloth?.fabricId) ?? null;
  if (!variant) return 'No fabric';
  const type = library?.typeById(variant.typeId) ?? null;
  return `${type?.name ?? 'Fabric'} · ${variant.name}`;
}

/** Is this piece closed and shaped well enough to be painted by a fragment? */
export function pieceCanTakeClothFragment(piece: PatternPiece): boolean {
  return piece.closed && piece.points.length >= 3;
}
