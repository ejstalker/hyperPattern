/**
 * The project's cloth assets, in a modal off the project menu.
 *
 * Left: every cloth in the project, with a small shape/colour preview. Right:
 * the selected cloth — its name, the studio fabric it is cut from, an optional
 * custom albedo texture, and the polygon outline with its bounding box. Points
 * can be dragged, edges double-clicked to add a point, and the box resized by
 * typing exact centimetres.
 */
import type { ClothAsset, ClothShape, Vec2 } from '../project/types';
import type { FabricLibrary } from '../fabrics/library';
import {
  clothColorHex,
  clothFabricLabel,
  clothSize,
  createRectClothShape,
  MIN_CLOTH_POINTS,
  normalizeClothShape,
  resolveClothMaterial,
  resizeClothShape,
} from '../cloth/cloth';
import { clothPreviewSvg } from '../cloth/preview';
import { imageFileToDataUrl } from '../render/imageDataUrl';

export type ClothPatch = {
  name?: string;
  fabricId?: string | null;
  albedoImage?: string | null;
  albedoImageName?: string | null;
  shape?: ClothShape;
};

export type ClothsModalCallbacks = {
  onClose: () => void;
  getCloths: () => readonly ClothAsset[];
  getFabrics: () => FabricLibrary;
  onEditStart?: () => void;
  onAdd: () => ClothAsset | null;
  onDuplicate: (id: string) => ClothAsset | null;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: ClothPatch) => void;
  onPlace: (id: string) => void;
};

type ViewBox = { x: number; y: number; w: number; h: number };

let _shapeClipSeq = 0;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function positive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export class ClothsModal {
  private readonly root: HTMLElement;
  private readonly callbacks: ClothsModalCallbacks;
  private activeId: string | null = null;
  private selectedVertex: number | null = null;
  private shapeView: ViewBox = { x: 0, y: 0, w: 1, h: 1 };
  private drag: {
    index: number;
    startClient: { x: number; y: number };
    startPoint: Vec2;
    view: ViewBox;
    rect: { left: number; top: number; width: number; height: number };
  } | null = null;
  private dragMove: ((event: PointerEvent) => void) | null = null;
  private dragUp: ((event: PointerEvent) => void) | null = null;

  constructor(root: HTMLElement, callbacks: ClothsModalCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
  }

  open(clothId?: string | null): void {
    const cloths = this.callbacks.getCloths();
    this.activeId =
      clothId && cloths.some((cloth) => cloth.id === clothId)
        ? clothId
        : cloths[0]?.id ?? null;
    this.selectedVertex = null;
    this.render();
  }

  close(): void {
    this.finishDrag();
    this.root.hidden = true;
    this.root.innerHTML = '';
    this.callbacks.onClose();
  }

  /** Re-render in place (the fabric library changed under an open modal). */
  refresh(): void {
    if (this.root.hidden) return;
    this.render();
  }

  private activeCloth(): ClothAsset | null {
    const cloths = this.callbacks.getCloths();
    if (this.activeId) {
      const found = cloths.find((cloth) => cloth.id === this.activeId);
      if (found) return found;
    }
    const first = cloths[0] ?? null;
    this.activeId = first?.id ?? null;
    return first;
  }

  private render(): void {
    const cloths = this.callbacks.getCloths();
    const cloth = this.activeCloth();
    const library = this.callbacks.getFabrics();
    this.root.hidden = false;
    this.root.innerHTML = `
      <div class="studio-modal-backdrop" data-modal-dismiss>
        <div class="studio-modal measure-modal cloth-modal" role="dialog" aria-labelledby="clothTitle">
          <div class="studio-modal-header">
            <h2 id="clothTitle">Cloth</h2>
            <button type="button" class="studio-modal-close" data-modal-close aria-label="Close">×</button>
          </div>
          ${
            cloth
              ? this.editorHtml(cloth, cloths, library)
              : this.emptyHtml()
          }
        </div>
      </div>
    `;
    this.bind();
    if (cloth) this.renderShapeEditor();
  }

  private emptyHtml(): string {
    return `
      <div class="cloth-layout is-empty">
        <aside class="cloth-list-side">
          <div class="fabric-list-head">
            <span>Project cloth</span>
            <div class="fabric-list-buttons">
              <button type="button" data-cloth-act="add" title="Add a cloth" aria-label="Add a cloth">+</button>
            </div>
          </div>
          <div class="cloth-list" role="tablist" aria-label="Project cloth"></div>
        </aside>
        <section class="cloth-body cloth-empty">
          <p class="muted">No cloth in this project yet. Add one to define a shaped piece of cloth, its fabric and optional albedo texture.</p>
          <button type="button" class="primary" data-cloth-act="add">Add cloth</button>
        </section>
      </div>
    `;
  }

  private editorHtml(
    cloth: ClothAsset,
    cloths: readonly ClothAsset[],
    library: FabricLibrary
  ): string {
    const size = clothSize(cloth);
    const tabs = cloths
      .map((entry) => {
        const entrySize = clothSize(entry);
        return `<button type="button" role="tab" class="cloth-tab${
          entry.id === cloth.id ? ' is-active' : ''
        }" data-cloth-id="${escapeHtml(entry.id)}" aria-selected="${entry.id === cloth.id}">
          <span class="cloth-tab-thumb">${clothPreviewSvg(entry, library, {
            showBounds: false,
            className: 'cloth-tab-preview',
          })}</span>
          <span class="cloth-tab-text">
            <span class="cloth-tab-name">${escapeHtml(entry.name)}</span>
            <span class="cloth-tab-meta">${escapeHtml(
              `${Math.round(entrySize.widthCm)} × ${Math.round(entrySize.heightCm)} cm`
            )}</span>
          </span>
        </button>`;
      })
      .join('');
    const fabricOptions = this.fabricOptionsHtml(library, cloth.fabricId);
    const texture = cloth.albedoImage;
    const material = resolveClothMaterial(cloth, library);
    const previewImage = material.albedoImage;
    return `
      <div class="cloth-layout">
        <aside class="cloth-list-side">
          <div class="fabric-list-head">
            <span>Project cloth</span>
            <div class="fabric-list-buttons">
              <button type="button" data-cloth-act="add" title="Add a cloth" aria-label="Add cloth">+</button>
              <button type="button" data-cloth-act="duplicate" title="Duplicate this cloth" aria-label="Duplicate cloth">⧉</button>
              <button type="button" data-cloth-act="remove" class="is-danger" title="Delete this cloth" aria-label="Delete cloth">−</button>
            </div>
          </div>
          <div class="cloth-list" role="tablist" aria-label="Project cloth">
            ${tabs}
          </div>
          <div class="cloth-list-footer">
            <button type="button" data-cloth-act="place" title="Show this cloth as a node on the project canvas">Place on canvas</button>
          </div>
        </aside>
        <section class="cloth-body">
          <div class="cloth-editor-top">
            <div class="cloth-editor-preview" data-cloth-preview>
              ${clothPreviewSvg(cloth, library, { showBounds: true })}
              <span class="cloth-preview-size" data-cloth-preview-size>${escapeHtml(
                `${size.widthCm.toFixed(1)} × ${size.heightCm.toFixed(1)} cm`
              )}</span>
            </div>
            <div class="cloth-editor-fields">
              <label class="cloth-field">
                <span>Name</span>
                <input type="text" data-cloth-name value="${escapeHtml(cloth.name)}" />
              </label>
              <label class="cloth-field">
                <span>Fabric</span>
                <select data-cloth-fabric>${fabricOptions}</select>
              </label>
              <p class="fabric-note">The fabric supplies physics and its base colour; the texture below replaces its albedo for this cloth.</p>
              <div class="cloth-texture">
                <span class="fabric-texture-label">Texture</span>
                ${
                  texture
                    ? `<img class="fabric-texture-thumb" src="${escapeHtml(texture)}" alt="" />`
                    : `<span class="fabric-texture-none">${
                        previewImage ? 'Using the fabric texture' : 'Using the fabric colour'
                      }</span>`
                }
                <button type="button" data-cloth-act="texture">${
                  texture ? 'Replace…' : 'Load image…'
                }</button>
                ${
                  texture
                    ? '<button type="button" data-cloth-act="clear-texture">Clear</button>'
                    : ''
                }
                <span class="fabric-texture-name">${escapeHtml(
                  cloth.albedoImageName ?? ''
                )}</span>
              </div>
            </div>
          </div>
          <div class="cloth-shape-section">
            <div class="cloth-shape-head">
              <span class="cloth-shape-title">Shape</span>
              <span class="cloth-shape-meta">${cloth.shape.points.length} points · ${escapeHtml(
                `${size.widthCm.toFixed(1)} × ${size.heightCm.toFixed(1)} cm`
              )} · ${escapeHtml(clothFabricLabel(cloth, library))}</span>
            </div>
            <div class="cloth-shape-toolbar">
              <label class="cloth-shape-field">
                <span>Width</span>
                <input type="number" min="1" step="0.5" data-cloth-width value="${size.widthCm.toFixed(
                  2
                )}" />
                <span>cm</span>
              </label>
              <label class="cloth-shape-field">
                <span>Height</span>
                <input type="number" min="1" step="0.5" data-cloth-height value="${size.heightCm.toFixed(
                  2
                )}" />
                <span>cm</span>
              </label>
              <button type="button" data-cloth-act="rectangle">Rectangle</button>
              <button type="button" data-cloth-act="delete-vertex"${
                this.selectedVertex === null || cloth.shape.points.length <= MIN_CLOTH_POINTS
                  ? ' disabled'
                  : ''
              }>Delete point</button>
              <span class="cloth-shape-hint">Drag points · double-click an edge to add one</span>
            </div>
            <div class="cloth-shape-editor" data-cloth-shape-editor></div>
          </div>
        </section>
      </div>
    `;
  }

  private fabricOptionsHtml(library: FabricLibrary, selectedId: string | null): string {
    const groups = library.types
      .map((type) => {
        const variants = library.variantsOf(type.id);
        if (variants.length === 0) return '';
        return `<optgroup label="${escapeHtml(type.name)}">${variants
          .map(
            (variant) =>
              `<option value="${escapeHtml(variant.id)}"${
                variant.id === selectedId ? ' selected' : ''
              }>${escapeHtml(variant.name)}</option>`
          )
          .join('')}</optgroup>`;
      })
      .join('');
    return `<option value="">No fabric</option>${groups}`;
  }

  private bind(): void {
    this.root.querySelector('[data-modal-dismiss]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.close();
    });
    this.root.querySelector('[data-modal-close]')?.addEventListener('click', () => this.close());

    this.root.querySelectorAll<HTMLButtonElement>('[data-cloth-id]').forEach((button) => {
      button.addEventListener('click', () => {
        this.activeId = button.dataset.clothId ?? null;
        this.selectedVertex = null;
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-cloth-act]').forEach((button) => {
      button.addEventListener('click', (e) => {
        e.preventDefault();
        if (button.disabled) return;
        const act = button.dataset.clothAct;
        if (act === 'add') {
          const created = this.callbacks.onAdd();
          if (!created) return;
          this.activeId = created.id;
          this.selectedVertex = null;
          this.render();
        } else if (act === 'duplicate') {
          const cloth = this.activeCloth();
          if (!cloth) return;
          const copy = this.callbacks.onDuplicate(cloth.id);
          if (!copy) return;
          this.activeId = copy.id;
          this.selectedVertex = null;
          this.render();
        } else if (act === 'remove') {
          const cloth = this.activeCloth();
          if (!cloth) return;
          if (!confirm(`Delete cloth “${cloth.name}”?`)) return;
          this.callbacks.onRemove(cloth.id);
          const remaining = this.callbacks.getCloths();
          this.activeId = remaining[0]?.id ?? null;
          this.selectedVertex = null;
          this.render();
        } else if (act === 'place') {
          const cloth = this.activeCloth();
          if (cloth) this.callbacks.onPlace(cloth.id);
        } else if (act === 'texture') {
          this.pickTexture();
        } else if (act === 'clear-texture') {
          const cloth = this.activeCloth();
          if (!cloth) return;
          this.callbacks.onEditStart?.();
          this.callbacks.onUpdate(cloth.id, { albedoImage: null, albedoImageName: null });
          this.render();
        } else if (act === 'rectangle') {
          const cloth = this.activeCloth();
          if (!cloth) return;
          this.callbacks.onEditStart?.();
          this.callbacks.onUpdate(cloth.id, {
            shape: createRectClothShape(cloth.shape.bounds.widthCm, cloth.shape.bounds.heightCm),
          });
          this.selectedVertex = null;
          this.render();
        } else if (act === 'delete-vertex') {
          this.deleteSelectedVertex();
        }
      });
    });

    const cloth = this.activeCloth();
    if (!cloth) return;
    this.root
      .querySelector<HTMLInputElement>('[data-cloth-name]')
      ?.addEventListener('change', (e) => {
        const value = (e.target as HTMLInputElement).value.trim() || 'Cloth';
        this.callbacks.onEditStart?.();
        this.callbacks.onUpdate(cloth.id, { name: value });
        this.render();
      });
    this.root
      .querySelector<HTMLSelectElement>('[data-cloth-fabric]')
      ?.addEventListener('change', (e) => {
        const value = (e.target as HTMLSelectElement).value || null;
        this.callbacks.onEditStart?.();
        this.callbacks.onUpdate(cloth.id, { fabricId: value });
        this.render();
      });
    this.root
      .querySelector<HTMLInputElement>('[data-cloth-width]')
      ?.addEventListener('change', (e) => {
        const width = Number((e.target as HTMLInputElement).value);
        if (!Number.isFinite(width) || width <= 0) {
          this.render();
          return;
        }
        this.callbacks.onEditStart?.();
        this.callbacks.onUpdate(cloth.id, {
          shape: resizeClothShape(cloth.shape, width, cloth.shape.bounds.heightCm),
        });
        this.selectedVertex = null;
        this.render();
      });
    this.root
      .querySelector<HTMLInputElement>('[data-cloth-height]')
      ?.addEventListener('change', (e) => {
        const height = Number((e.target as HTMLInputElement).value);
        if (!Number.isFinite(height) || height <= 0) {
          this.render();
          return;
        }
        this.callbacks.onEditStart?.();
        this.callbacks.onUpdate(cloth.id, {
          shape: resizeClothShape(cloth.shape, cloth.shape.bounds.widthCm, height),
        });
        this.selectedVertex = null;
        this.render();
      });
  }

  private pickTexture(): void {
    const cloth = this.activeCloth();
    if (!cloth) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    document.body.appendChild(input);
    input.addEventListener('cancel', () => input.remove());
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      void imageFileToDataUrl(file)
        .then((url) => {
          this.callbacks.onEditStart?.();
          this.callbacks.onUpdate(cloth.id, { albedoImage: url, albedoImageName: file.name });
          this.render();
        })
        .catch(() => {
          const label = this.root.querySelector('.fabric-texture-name');
          if (label) label.textContent = 'Could not read that image';
        });
    });
    input.click();
  }

  private deleteSelectedVertex(): void {
    const cloth = this.activeCloth();
    if (!cloth || this.selectedVertex === null) return;
    if (cloth.shape.points.length <= MIN_CLOTH_POINTS) return;
    const points = cloth.shape.points
      .filter((_, index) => index !== this.selectedVertex)
      .map((point) => ({ ...point }));
    this.callbacks.onEditStart?.();
    this.callbacks.onUpdate(cloth.id, { shape: normalizeClothShape({ points }) });
    this.selectedVertex = null;
    this.render();
  }

  private shapeViewFor(cloth: ClothAsset): ViewBox {
    const bounds = cloth.shape.bounds;
    const pad = Math.max(bounds.widthCm, bounds.heightCm, 1) * 0.16;
    return {
      x: bounds.x - pad,
      y: bounds.y - pad,
      w: Math.max(1, bounds.widthCm + pad * 2),
      h: Math.max(1, bounds.heightCm + pad * 2),
    };
  }

  private clientToView(
    rect: { left: number; top: number; width: number; height: number },
    view: ViewBox,
    clientX: number,
    clientY: number
  ): Vec2 {
    if (rect.width < 1 || rect.height < 1) return { x: view.x, y: view.y };
    const scale = Math.min(rect.width / view.w, rect.height / view.h);
    const offsetX = (rect.width - view.w * scale) / 2;
    const offsetY = (rect.height - view.h * scale) / 2;
    return {
      x: view.x + (clientX - rect.left - offsetX) / (scale || 1),
      y: view.y + (clientY - rect.top - offsetY) / (scale || 1),
    };
  }

  private renderShapeEditor(viewOverride?: ViewBox): void {
    const host = this.root.querySelector<HTMLElement>('[data-cloth-shape-editor]');
    if (!host) return;
    const cloth = this.activeCloth();
    if (!cloth) {
      host.innerHTML = '';
      return;
    }
    const library = this.callbacks.getFabrics();
    const bounds = cloth.shape.bounds;
    const view = viewOverride ?? this.shapeViewFor(cloth);
    this.shapeView = view;
    const points = cloth.shape.points;
    const pointsAttr = points.map((point) => `${point.x},${point.y}`).join(' ');
    const color = clothColorHex(cloth, library);
    const material = resolveClothMaterial(cloth, library);
    const clipId = `cloth-shape-clip-${(_shapeClipSeq += 1)}`;
    const maxSide = Math.max(bounds.widthCm, bounds.heightCm, 1);
    const vertexRadius = maxSide * 0.022;
    const edgeHitWidth = maxSide * 0.045;
    const texture = material.albedoImage
      ? `<defs><clipPath id="${clipId}"><polygon points="${pointsAttr}" /></clipPath></defs>
         <image href="${escapeHtml(material.albedoImage)}" x="${bounds.x}" y="${bounds.y}"
           width="${bounds.widthCm}" height="${bounds.heightCm}" preserveAspectRatio="none"
           clip-path="url(#${clipId})" opacity="0.85" pointer-events="none" />`
      : '';
    const edges = points
      .map((point, index) => {
        const next = points[(index + 1) % points.length]!;
        return `<line class="cloth-shape-edge" data-edge-index="${index}"
          x1="${point.x}" y1="${point.y}" x2="${next.x}" y2="${next.y}"
          stroke-width="${edgeHitWidth}" />`;
      })
      .join('');
    const vertices = points
      .map(
        (point, index) => `<circle class="cloth-shape-vertex${
          index === this.selectedVertex ? ' is-selected' : ''
        }" data-vertex-index="${index}" cx="${point.x}" cy="${point.y}" r="${vertexRadius}" />`
      )
      .join('');
    host.innerHTML = `
      <svg class="cloth-shape-svg" viewBox="${view.x} ${view.y} ${view.w} ${view.h}"
        preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeHtml(
          `${cloth.name} shape editor`
        )}">
        <rect class="cloth-shape-stage" x="${view.x}" y="${view.y}" width="${view.w}" height="${view.h}" />
        <rect class="cloth-shape-bounds" x="${bounds.x}" y="${bounds.y}"
          width="${bounds.widthCm}" height="${bounds.heightCm}" />
        <polygon class="cloth-shape-fill" points="${pointsAttr}" fill="${color}" />
        ${texture}
        <polygon class="cloth-shape-outline" points="${pointsAttr}" fill="none" />
        ${edges}
        ${vertices}
      </svg>
    `;
    const svg = host.querySelector<SVGSVGElement>('.cloth-shape-svg');
    if (!svg) return;
    host.querySelectorAll<SVGLineElement>('[data-edge-index]').forEach((line) => {
      line.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const edgeIndex = Number(line.dataset.edgeIndex);
        if (!Number.isFinite(edgeIndex)) return;
        this.insertVertexOnEdge(edgeIndex, view, e.clientX, e.clientY);
      });
    });
    host.querySelectorAll<SVGCircleElement>('[data-vertex-index]').forEach((circle) => {
      circle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const index = Number(circle.dataset.vertexIndex);
        if (!Number.isFinite(index)) return;
        this.beginVertexDrag(index, view, e);
      });
    });
    svg.addEventListener('pointerdown', (e) => {
      if (e.target === svg || (e.target as Element).classList?.contains('cloth-shape-stage')) {
        if (this.selectedVertex !== null) {
          this.selectedVertex = null;
          this.renderShapeEditor(view);
        }
      }
    });
  }

  private beginVertexDrag(index: number, view: ViewBox, event: PointerEvent): void {
    const cloth = this.activeCloth();
    if (!cloth) return;
    const svg = this.root.querySelector<SVGSVGElement>('.cloth-shape-svg');
    if (!svg) return;
    const bounds = svg.getBoundingClientRect();
    this.finishDrag();
    this.selectedVertex = index;
    this.drag = {
      index,
      startClient: { x: event.clientX, y: event.clientY },
      startPoint: { ...cloth.shape.points[index]! },
      view,
      rect: {
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
      },
    };
    this.callbacks.onEditStart?.();
    this.dragMove = (moveEvent: PointerEvent) => {
      const drag = this.drag;
      const current = this.activeCloth();
      if (!drag || !current) return;
      const currentPoint = this.clientToView(
        drag.rect,
        drag.view,
        moveEvent.clientX,
        moveEvent.clientY
      );
      const startViewPoint = this.clientToView(
        drag.rect,
        drag.view,
        drag.startClient.x,
        drag.startClient.y
      );
      const dx = currentPoint.x - startViewPoint.x;
      const dy = currentPoint.y - startViewPoint.y;
      const points = current.shape.points.map((point) => ({ ...point }));
      points[drag.index] = {
        x: drag.startPoint.x + dx,
        y: drag.startPoint.y + dy,
      };
      const shape = normalizeClothShape({ points });
      this.callbacks.onUpdate(current.id, { shape });
      this.renderShapeEditor(drag.view);
      this.updatePreviewDom(current);
    };
    this.dragUp = () => {
      const drag = this.drag;
      this.finishDrag();
      if (drag) this.render();
    };
    window.addEventListener('pointermove', this.dragMove);
    window.addEventListener('pointerup', this.dragUp, { once: true });
    window.addEventListener('pointercancel', this.dragUp, { once: true });
  }

  private finishDrag(): void {
    if (this.dragMove) window.removeEventListener('pointermove', this.dragMove);
    if (this.dragUp) {
      window.removeEventListener('pointerup', this.dragUp);
      window.removeEventListener('pointercancel', this.dragUp);
    }
    this.dragMove = null;
    this.dragUp = null;
    this.drag = null;
  }

  private updatePreviewDom(cloth: ClothAsset): void {
    const library = this.callbacks.getFabrics();
    const host = this.root.querySelector<HTMLElement>('[data-cloth-preview]');
    if (host) {
      host.innerHTML = `${clothPreviewSvg(cloth, library, { showBounds: true })}<span class="cloth-preview-size" data-cloth-preview-size>${escapeHtml(
        `${cloth.shape.bounds.widthCm.toFixed(1)} × ${cloth.shape.bounds.heightCm.toFixed(1)} cm`
      )}</span>`;
    }
    const width = this.root.querySelector<HTMLInputElement>('[data-cloth-width]');
    if (width) width.value = cloth.shape.bounds.widthCm.toFixed(2);
    const height = this.root.querySelector<HTMLInputElement>('[data-cloth-height]');
    if (height) height.value = cloth.shape.bounds.heightCm.toFixed(2);
  }

  private insertVertexOnEdge(
    edgeIndex: number,
    view: ViewBox,
    clientX: number,
    clientY: number
  ): void {
    const cloth = this.activeCloth();
    if (!cloth) return;
    const svg = this.root.querySelector<SVGSVGElement>('.cloth-shape-svg');
    if (!svg) return;
    const points = cloth.shape.points;
    if (edgeIndex < 0 || edgeIndex >= points.length) return;
    const a = points[edgeIndex]!;
    const b = points[(edgeIndex + 1) % points.length]!;
    const p = this.clientToView(svg.getBoundingClientRect(), view, clientX, clientY);
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const lengthSq = abx * abx + aby * aby;
    const t =
      lengthSq > 1e-9
        ? Math.min(0.95, Math.max(0.05, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lengthSq))
        : 0.5;
    const inserted: Vec2 = {
      x: a.x + abx * t,
      y: a.y + aby * t,
    };
    const nextPoints: Vec2[] = [];
    for (let i = 0; i < points.length; i += 1) {
      nextPoints.push({ ...points[i]! });
      if (i === edgeIndex) nextPoints.push(inserted);
    }
    const shape = normalizeClothShape({ points: nextPoints });
    this.callbacks.onEditStart?.();
    this.callbacks.onUpdate(cloth.id, { shape });
    this.selectedVertex = edgeIndex + 1;
    this.render();
  }
}
