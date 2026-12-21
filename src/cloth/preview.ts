/**
 * SVG previews of project cloths, shared by canvas nodes, the cloth manager
 * and the pattern editor's "add cloth" menu.
 */
import type { ClothAsset, UnitDisplay } from '../project/types';
import type { FabricLibrary } from '../fabrics/library';
import { formatLength } from '../project/types';
import { clothColorHex, clothSize } from './cloth';

let _clipSeq = 0;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/'/g, '&#39;');
}

export type ClothPreviewOptions = {
  /** Draw the dashed bounding box around the shape. */
  showBounds?: boolean;
  /** Extra class on the returned `<svg>`. */
  className?: string;
  /** Unit for the accessible title's size readout. */
  unit?: UnitDisplay;
};

/** An inline SVG preview of a cloth's shape, colour, texture and size. */
export function clothPreviewSvg(
  cloth: ClothAsset,
  library: FabricLibrary | null | undefined,
  options: ClothPreviewOptions = {}
): string {
  const bounds = cloth.shape.bounds;
  const width = Math.max(0.01, bounds.widthCm);
  const height = Math.max(0.01, bounds.heightCm);
  const pad = Math.max(width, height) * 0.07;
  const viewBox = `${bounds.x - pad} ${bounds.y - pad} ${width + pad * 2} ${height + pad * 2}`;
  const points = cloth.shape.points.map((point) => `${point.x},${point.y}`).join(' ');
  const color = clothColorHex(cloth, library);
  const variant = library?.variantById(cloth.fabricId) ?? null;
  const albedoImage = cloth.albedoImage ?? variant?.albedoImage;
  const clipId = `cloth-preview-clip-${(_clipSeq += 1)}`;
  const size = clothSize(cloth);
  const unit = options.unit ?? 'cm';
  const sizeLabel = `${formatLength(size.widthCm, unit, 1)} × ${formatLength(
    size.heightCm,
    unit,
    1
  )}`;
  const shape = `<polygon class="cloth-preview-shape" points="${points}" fill="${color}" />`;
  const texture = albedoImage
    ? `<defs><clipPath id="${clipId}"><polygon points="${points}" /></clipPath></defs>
       <image class="cloth-preview-texture" href="${escapeAttr(albedoImage)}"
         x="${bounds.x}" y="${bounds.y}" width="${width}" height="${height}"
         preserveAspectRatio="none" clip-path="url(#${clipId})" />`
    : '';
  const outline = `<polygon class="cloth-preview-outline" points="${points}" fill="none" />`;
  const box =
    options.showBounds === false
      ? ''
      : `<rect class="cloth-preview-bounds" x="${bounds.x}" y="${bounds.y}"
           width="${width}" height="${height}" fill="none" stroke-dasharray="4 3" />`;
  return `<svg class="cloth-preview-svg${options.className ? ` ${options.className}` : ''}"
    viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet" role="img"
    aria-label="${escapeAttr(`${cloth.name} — ${sizeLabel}`)}">
    <title>${escapeHtml(`${cloth.name} — ${sizeLabel}`)}</title>
    ${shape}
    ${texture}
    ${outline}
    ${box}
  </svg>`;
}
