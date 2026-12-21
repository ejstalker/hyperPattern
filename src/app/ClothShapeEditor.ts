/**
 * Inline polygon editor for a project cloth on an expanded cloth node.
 *
 * The cloth node's preview uses the pattern editor's vocabulary: a Move / Add
 * tool rail, pattern-style points, dragging with Move, and Add inserting a point
 * on the edge under the pointer. The polygon is painted with the cloth's colour
 * and albedo texture so edits stay over the material the cloth represents.
 */
import type { ClothAsset, ClothShape, UnitDisplay, Vec2 } from '../project/types';
import { formatLength } from '../project/types';
import type { FabricLibrary } from '../fabrics/library';
import {
  clothColorHex,
  clothSize,
  MIN_CLOTH_POINTS,
  normalizeClothShape,
  resolveClothMaterial,
} from '../cloth/cloth';
import { closestPointOnSegment, dist, pointInPolygon } from '../pattern/geometry';

export type ClothShapeTool = 'move' | 'add';

export type ClothShapeEditorCallbacks = {
  getFabrics: () => FabricLibrary | null | undefined;
  getUnit?: () => UnitDisplay;
  /** Called once at the start of an edit gesture, before the first change. */
  onEditStart?: () => void;
  /** Called for every shape change, including each frame of a drag. */
  onShapeChange: (clothId: string, shape: ClothShape) => void;
  onEditEnd?: () => void;
};

type ViewBox = { x: number; y: number; w: number; h: number };
type RectLike = { left: number; top: number; width: number; height: number };
type BBox = { minX: number; minY: number; maxX: number; maxY: number };
type ScaleHandle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

type MoveDrag = {
  kind: 'move';
  indices: number[];
  startPoints: Vec2[];
  startClient: { x: number; y: number };
  startViewPoint: Vec2;
  rect: RectLike;
  view: ViewBox;
  editStarted: boolean;
  changed: boolean;
};

type ScaleDrag = {
  kind: 'scale';
  handle: ScaleHandle;
  axis: 'both' | 'x' | 'y';
  indices: number[];
  startPoints: Vec2[];
  box: BBox;
  fixed: Vec2;
  center: Vec2;
  startSize: Vec2;
  centerSize: Vec2;
  startClient: { x: number; y: number };
  startViewPoint: Vec2;
  rect: RectLike;
  view: ViewBox;
  editStarted: boolean;
  changed: boolean;
};

type MarqueeDrag = {
  kind: 'marquee';
  additive: boolean;
  startClient: { x: number; y: number };
  startViewPoint: Vec2;
  current: Vec2;
  rect: RectLike;
  view: ViewBox;
};

type PanDrag = {
  kind: 'pan';
  startClient: { x: number; y: number };
  startView: { x: number; y: number };
  rect: RectLike;
  view: ViewBox;
};

type DragState = MoveDrag | ScaleDrag | MarqueeDrag | PanDrag;

type SnapGuide =
  | {
      kind: 'axis';
      axis: 'x' | 'y';
      at: number;
      from: number;
      to: number;
      center?: boolean;
    }
  | { kind: 'mid'; at: Vec2; a: Vec2; b: Vec2 };

type SnapMidTarget = { at: Vec2; a: Vec2; b: Vec2 };

const MIN_ZOOM_FACTOR = 0.25;
const MAX_ZOOM_FACTOR = 16;
const CORNER_HANDLES: ReadonlyArray<ScaleHandle> = ['nw', 'ne', 'sw', 'se'];

const MOVE_ICON = `<path fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" d="M3.6 1.9 L3.6 12.5 L6.5 9.8 L8.4 14.1 L10.5 13.1 L8.6 8.9 L12.7 8.9 Z"/>`;
const ADD_ICON = `<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M8 2.8 V13.2 M2.8 8 H13.2"/>`;

let _clipSeq = 0;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class ClothShapeEditor {
  private host: HTMLElement | null = null;
  private cloth: ClothAsset | null = null;
  private tool: ClothShapeTool = 'move';
  private selectedVertices = new Set<number>();
  private view: ViewBox = { x: 0, y: 0, w: 1, h: 1 };
  private viewBox: ViewBox | null = null;
  private viewTouched = false;
  private snapEnabled = true;
  private snapGuides: SnapGuide[] = [];
  private drag: DragState | null = null;
  private dragMove: ((event: PointerEvent) => void) | null = null;
  private dragUp: ((event: PointerEvent) => void) | null = null;
  private keyHandler: ((event: KeyboardEvent) => void) | null = null;
  private wheelHandler: ((event: WheelEvent) => void) | null = null;

  constructor(private readonly callbacks: ClothShapeEditorCallbacks) {}

  isMountedIn(host: HTMLElement): boolean {
    return this.host === host;
  }

  currentTool(): ClothShapeTool {
    return this.tool;
  }

  /** Attach to a cloth node's preview host and draw the cloth's polygon. */
  mount(host: HTMLElement, cloth: ClothAsset): void {
    if (this.host !== host) {
      this.detach();
      this.host = host;
      host.classList.add('is-cloth-editing');
      this.keyHandler = (event) => this.onKeyDown(event);
      // Capture phase: the board's pattern editors listen on document capture,
      // and an expanded cloth node owns these keys while it is open.
      window.addEventListener('keydown', this.keyHandler, true);
      this.wheelHandler = (event) => this.onWheel(event);
      host.addEventListener('wheel', this.wheelHandler, { passive: false });
    }
    if (this.cloth?.id !== cloth.id) {
      this.finishDrag();
      this.selectedVertices.clear();
      this.tool = 'move';
      this.viewTouched = false;
      this.viewBox = null;
    }
    this.cloth = cloth;
    this.clampSelection();
    this.render();
  }

  /** Redraw after the host has updated the cloth asset (fabric, texture, shape). */
  update(cloth: ClothAsset): void {
    if (!this.host) return;
    this.cloth = cloth;
    if (!this.viewTouched) this.viewBox = null;
    this.clampSelection();
    this.render();
  }

  /** Detach from the host, removing the editing chrome and window listeners. */
  detach(): void {
    this.finishDrag();
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler, true);
      this.keyHandler = null;
    }
    if (this.host && this.wheelHandler) {
      this.host.removeEventListener('wheel', this.wheelHandler);
    }
    this.wheelHandler = null;
    this.host?.classList.remove('is-cloth-editing');
    this.host = null;
    this.cloth = null;
    this.selectedVertices.clear();
    this.viewBox = null;
    this.viewTouched = false;
    this.snapEnabled = true;
    this.snapGuides = [];
    this.tool = 'move';
  }

  setTool(tool: ClothShapeTool): void {
    if (this.tool === tool) return;
    this.finishDrag();
    this.tool = tool;
    this.render();
  }

  /** Delete the selected polygon points, keeping the three-point minimum. */
  deleteSelectedVertices(): boolean {
    const cloth = this.cloth;
    if (!cloth || this.selectedVertices.size === 0) return false;
    if (cloth.shape.points.length - this.selectedVertices.size < MIN_CLOTH_POINTS) return false;
    const points = cloth.shape.points
      .filter((_, index) => !this.selectedVertices.has(index))
      .map((point) => ({ ...point }));
    const shape = normalizeClothShape({ points });
    this.selectedVertices.clear();
    this.cloth = { ...cloth, shape };
    this.callbacks.onEditStart?.();
    this.callbacks.onShapeChange(cloth.id, shape);
    this.render();
    return true;
  }

  private clampSelection(): void {
    if (!this.cloth) {
      this.selectedVertices.clear();
      return;
    }
    for (const index of [...this.selectedVertices]) {
      if (index < 0 || index >= this.cloth.shape.points.length) {
        this.selectedVertices.delete(index);
      }
    }
  }

  private selectedIndices(): number[] {
    return [...this.selectedVertices].sort((a, b) => a - b);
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

  private render(): void {
    const host = this.host;
    const cloth = this.cloth;
    if (!host || !cloth) return;

    const library = this.callbacks.getFabrics();
    const fit = this.shapeViewFor(cloth);
    const view =
      this.drag && this.drag.kind !== 'pan'
        ? this.drag.view
        : this.viewTouched && this.viewBox
          ? this.viewBox
          : fit;
    this.view = view;
    if (!this.viewTouched || !this.viewBox) this.viewBox = view;
    const bounds = cloth.shape.bounds;
    const width = Math.max(0.01, bounds.widthCm);
    const height = Math.max(0.01, bounds.heightCm);
    const points = cloth.shape.points;
    const pointsAttr = points.map((point) => `${point.x},${point.y}`).join(' ');
    const color = clothColorHex(cloth, library);
    const material = resolveClothMaterial(cloth, library);
    const clipId = `cloth-shape-clip-${(_clipSeq += 1)}`;
    const maxView = Math.max(view.w, view.h, 1);
    const vertexR = maxView * 0.011;
    const handleSize = maxView * 0.017;
    const dashOn = maxView * 0.012;
    const dashOff = maxView * 0.007;
    const size = clothSize(cloth);
    const unit = this.callbacks.getUnit?.() ?? 'cm';
    const sizeLabel = `${formatLength(size.widthCm, unit, 1)} × ${formatLength(
      size.heightCm,
      unit,
      1
    )}`;
    const texture = material.albedoImage
      ? `<defs><clipPath id="${clipId}"><polygon points="${pointsAttr}" /></clipPath></defs>
         <image class="cloth-preview-texture" href="${escapeHtml(material.albedoImage)}"
           x="${bounds.x}" y="${bounds.y}" width="${width}" height="${height}"
           preserveAspectRatio="none" clip-path="url(#${clipId})" pointer-events="none" />`
      : '';
    const edgeLengths = this.edgeLabelsHtml(points, unit, maxView);
    const selected = this.selectedIndices();
    const selectedSet = new Set(selected);
    const vertices = points
      .map(
        (point, index) =>
          `<circle class="pattern-point cloth-shape-vertex${
            selectedSet.has(index) ? ' selected' : ''
          }" data-cloth-vertex="${index}" cx="${point.x}" cy="${point.y}" r="${vertexR}" />`
      )
      .join('');

    const selectionBox =
      this.tool === 'move' && selected.length >= 2
        ? this.selectionBoxFor(points, selected, view)
        : null;
    let selectionChrome = '';
    if (selectionBox) {
      const x = selectionBox.minX;
      const y = selectionBox.minY;
      const w = selectionBox.maxX - selectionBox.minX;
      const h = selectionBox.maxY - selectionBox.minY;
      const midX = x + w / 2;
      const midY = y + h / 2;
      const handles: Array<{ handle: ScaleHandle; cx: number; cy: number }> = [
        { handle: 'nw', cx: x, cy: y },
        { handle: 'ne', cx: x + w, cy: y },
        { handle: 'sw', cx: x, cy: y + h },
        { handle: 'se', cx: x + w, cy: y + h },
        { handle: 'n', cx: midX, cy: y },
        { handle: 's', cx: midX, cy: y + h },
        { handle: 'w', cx: x, cy: midY },
        { handle: 'e', cx: x + w, cy: midY },
      ];
      selectionChrome =
        `<rect class="pattern-selection-box" x="${x}" y="${y}" width="${w}" height="${h}"
          pointer-events="none" stroke-width="1.75" vector-effect="non-scaling-stroke"
          stroke-dasharray="${dashOn} ${dashOff}" />` +
        handles
          .map(
            (c) =>
              `<rect class="pattern-scale-handle" data-cloth-scale-handle="${c.handle}"
                data-handle="${c.handle}"${
                  CORNER_HANDLES.includes(c.handle) ? ` data-corner="${c.handle}"` : ''
                } x="${c.cx - handleSize / 2}" y="${c.cy - handleSize / 2}"
                width="${handleSize}" height="${handleSize}"
                stroke-width="1.5" vector-effect="non-scaling-stroke" />`
          )
          .join('');
    }

    let marquee = '';
    if (this.drag?.kind === 'marquee') {
      const d = this.drag;
      const x = Math.min(d.startViewPoint.x, d.current.x);
      const y = Math.min(d.startViewPoint.y, d.current.y);
      const w = Math.abs(d.current.x - d.startViewPoint.x);
      const h = Math.abs(d.current.y - d.startViewPoint.y);
      marquee = `<rect class="pattern-marquee" x="${x}" y="${y}" width="${w}" height="${h}"
        pointer-events="none" stroke-width="1.5" vector-effect="non-scaling-stroke"
        stroke-dasharray="${dashOn} ${dashOff}" />`;
    }

    const zoomPercent = Math.max(1, Math.round((fit.w / Math.max(view.w, 1e-6)) * 100));
    const snapGuides = this.snapGuidesHtml(maxView);
    const svgClass = `cloth-node-shape-svg${this.tool === 'add' ? ' is-add' : ''}${
      this.drag?.kind === 'pan' ? ' is-panning' : ''
    }`;
    host.innerHTML = `
      <div class="pattern-toolbar cloth-node-toolbar" role="toolbar" aria-label="Cloth shape tools">
        <div class="pattern-toolbar-tools" role="group" aria-label="Cloth shape tools">
          ${this.toolButtonHtml('move', 'Move', 'V', MOVE_ICON, 'Move — drag points or the cloth · V')}
          ${this.toolButtonHtml('add', 'Add', 'A', ADD_ICON, 'Add — click the cloth to add a point · A')}
        </div>
      </div>
      <div class="cloth-node-zoom" role="group" aria-label="Cloth view">
        <button type="button" data-cloth-zoom="out" title="Zoom out" aria-label="Zoom out">−</button>
        <span class="cloth-node-zoom-readout" data-cloth-zoom-readout>${zoomPercent}%</span>
        <button type="button" data-cloth-zoom="in" title="Zoom in" aria-label="Zoom in">+</button>
        <button type="button" data-cloth-zoom="fit" title="Fit to cloth" aria-label="Fit to cloth">Fit</button>
        <button type="button" data-cloth-snap class="${
          this.snapEnabled ? 'active' : ''
        }" aria-pressed="${this.snapEnabled}" title="Snap to points and center lines">Snap</button>
      </div>
      <svg class="${svgClass}"
        viewBox="${view.x} ${view.y} ${view.w} ${view.h}"
        preserveAspectRatio="xMidYMid meet" role="img"
        aria-label="${escapeHtml(`${cloth.name} shape editor — ${sizeLabel}`)}">
        <rect class="cloth-shape-stage" x="${view.x}" y="${view.y}" width="${view.w}" height="${view.h}" />
        <rect class="cloth-preview-bounds" x="${bounds.x}" y="${bounds.y}"
          width="${width}" height="${height}" fill="none" stroke-dasharray="4 3" />
        <polygon class="cloth-preview-shape" points="${pointsAttr}" fill="${color}" />
        ${texture}
        <polygon class="cloth-preview-outline" points="${pointsAttr}" fill="none" />
        ${edgeLengths}
        ${vertices}
        ${selectionChrome}
        ${snapGuides}
        ${marquee}
      </svg>
    `;

    host.querySelectorAll<HTMLButtonElement>('[data-cloth-shape-tool]').forEach((button) => {
      button.addEventListener('pointerdown', (event) => event.stopPropagation());
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const tool = button.dataset.clothShapeTool;
        if (tool === 'move' || tool === 'add') this.setTool(tool);
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-cloth-zoom]').forEach((button) => {
      button.addEventListener('pointerdown', (event) => event.stopPropagation());
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const action = button.dataset.clothZoom;
        if (action === 'in') this.zoomByFactor(0.84);
        else if (action === 'out') this.zoomByFactor(1.19);
        else if (action === 'fit') this.fitView();
      });
    });
    host.querySelector('[data-cloth-snap]')?.addEventListener('pointerdown', (event) =>
      event.stopPropagation()
    );
    host.querySelector('[data-cloth-snap]')?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.snapEnabled = !this.snapEnabled;
      this.snapGuides = [];
      this.render();
    });
    const svg = host.querySelector<SVGSVGElement>('.cloth-node-shape-svg');
    svg?.addEventListener('pointerdown', (event) => this.onPointerDown(event, svg));
  }

  private toolButtonHtml(
    tool: ClothShapeTool,
    label: string,
    key: string,
    icon: string,
    tip: string
  ): string {
    const active = this.tool === tool;
    return `<button type="button" data-cloth-shape-tool="${tool}"${
      active ? ' class="active"' : ''
    } aria-label="${label}" aria-pressed="${active}" title="${escapeHtml(tip)}">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">${icon}</svg>
      <span class="pattern-tool-key" aria-hidden="true">${key}</span>
    </button>`;
  }

  private onPointerDown(event: PointerEvent, svg: SVGSVGElement): void {
    const cloth = this.cloth;
    if (!cloth) return;
    const target = event.target as Element | null;
    const targetScaleHandle = target?.closest?.(
      '[data-cloth-scale-handle]'
    ) as SVGElement | null;
    const scaleHandle = this.parseScaleHandle(targetScaleHandle?.dataset.clothScaleHandle);
    const targetVertex = target?.closest?.('[data-cloth-vertex]') as SVGElement | null;

    if (event.button === 1 || (event.button === 0 && event.altKey && !scaleHandle)) {
      event.preventDefault();
      event.stopPropagation();
      this.beginPanDrag(event, svg.getBoundingClientRect(), this.view);
      return;
    }
    if (event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();

    const rect = svg.getBoundingClientRect();
    const view = this.view;
    const p = this.clientToView(rect, view, event.clientX, event.clientY);
    const points = cloth.shape.points;
    const scale = this.viewScale(rect, view);
    const hitRadius = 8 / Math.max(scale, 1e-6);

    if (this.tool === 'move' && scaleHandle && this.selectedVertices.size >= 2) {
      const box = this.selectionBoxFor(points, this.selectedIndices(), view);
      if (box) {
        this.beginScaleDrag(scaleHandle, box, p, event, rect, view, points);
        return;
      }
    }

    let vertex = this.vertexIndexAt(p, points, hitRadius);
    if (targetVertex?.dataset.clothVertex !== undefined) {
      const parsed = Number(targetVertex.dataset.clothVertex);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed < points.length) vertex = parsed;
    }

    if (this.tool === 'move') {
      if (vertex !== null) {
        if (event.shiftKey) {
          if (this.selectedVertices.has(vertex)) this.selectedVertices.delete(vertex);
          else this.selectedVertices.add(vertex);
          this.render();
          return;
        }
        if (!this.selectedVertices.has(vertex)) {
          this.selectedVertices.clear();
          this.selectedVertices.add(vertex);
        }
        this.beginMoveDrag(this.selectedIndices(), p, event, rect, view, points, false);
        return;
      }
      const selected = this.selectedIndices();
      if (selected.length >= 2) {
        const box = this.selectionBoxFor(points, selected, view);
        if (box && this.pointInBox(p, box)) {
          this.beginMoveDrag(selected, p, event, rect, view, points, false);
          return;
        }
      }
      if (pointInPolygon(p, points)) {
        this.selectedVertices.clear();
        this.beginMoveDrag(
          points.map((_, index) => index),
          p,
          event,
          rect,
          view,
          points,
          false
        );
        return;
      }
      this.beginMarqueeDrag(event, rect, view, p);
      return;
    }

    if (vertex !== null) {
      this.selectedVertices.clear();
      this.selectedVertices.add(vertex);
      this.render();
      return;
    }
    const edge = this.nearestEdge(p, points);
    const inside = pointInPolygon(p, points);
    if (!edge || (!inside && edge.dist > hitRadius * 1.8)) {
      if (this.selectedVertices.size > 0) {
        this.selectedVertices.clear();
        this.render();
      }
      return;
    }
    const a = points[edge.index]!;
    const b = points[(edge.index + 1) % points.length]!;
    if (dist(edge.point, a) <= hitRadius || dist(edge.point, b) <= hitRadius) {
      this.selectedVertices.clear();
      this.selectedVertices.add(
        dist(edge.point, a) <= dist(edge.point, b)
          ? edge.index
          : (edge.index + 1) % points.length
      );
      this.render();
      return;
    }
    const nextPoints: Vec2[] = [];
    for (let i = 0; i < points.length; i += 1) {
      nextPoints.push({ ...points[i]! });
      if (i === edge.index) nextPoints.push({ ...edge.point });
    }
    const shape = normalizeClothShape({ points: nextPoints });
    const newIndex = edge.index + 1;
    this.selectedVertices.clear();
    this.selectedVertices.add(newIndex);
    this.cloth = { ...cloth, shape };
    this.callbacks.onEditStart?.();
    this.callbacks.onShapeChange(cloth.id, shape);
    this.beginMoveDrag([newIndex], p, event, rect, view, nextPoints, true);
  }

  private beginMoveDrag(
    indices: number[],
    startViewPoint: Vec2,
    event: PointerEvent,
    rect: RectLike,
    view: ViewBox,
    points: readonly Vec2[],
    editStarted: boolean
  ): void {
    this.finishDrag();
    this.drag = {
      kind: 'move',
      indices: [...indices],
      startPoints: points.map((point) => ({ ...point })),
      startClient: { x: event.clientX, y: event.clientY },
      startViewPoint: { ...startViewPoint },
      rect: this.copyRect(rect),
      view: { ...view },
      editStarted,
      changed: editStarted,
    };
    this.attachDragListeners();
    this.render();
  }

  private beginScaleDrag(
    handle: ScaleHandle,
    box: BBox,
    startViewPoint: Vec2,
    event: PointerEvent,
    rect: RectLike,
    view: ViewBox,
    points: readonly Vec2[]
  ): void {
    const indices = this.selectedIndices();
    const fixed = this.scaleFixedPoint(box, handle);
    const center = {
      x: (box.minX + box.maxX) / 2,
      y: (box.minY + box.maxY) / 2,
    };
    const handlePoint = this.scaleHandleCentre(box, handle);
    this.finishDrag();
    this.drag = {
      kind: 'scale',
      handle,
      axis: this.scaleAxisForHandle(handle),
      indices,
      startPoints: points.map((point) => ({ ...point })),
      box: { ...box },
      fixed,
      center,
      startSize: { x: handlePoint.x - fixed.x, y: handlePoint.y - fixed.y },
      centerSize: { x: handlePoint.x - center.x, y: handlePoint.y - center.y },
      startClient: { x: event.clientX, y: event.clientY },
      startViewPoint: { ...startViewPoint },
      rect: this.copyRect(rect),
      view: { ...view },
      editStarted: false,
      changed: false,
    };
    this.attachDragListeners();
    this.render();
  }

  private beginMarqueeDrag(
    event: PointerEvent,
    rect: RectLike,
    view: ViewBox,
    startViewPoint: Vec2
  ): void {
    this.finishDrag();
    this.drag = {
      kind: 'marquee',
      additive: event.shiftKey,
      startClient: { x: event.clientX, y: event.clientY },
      startViewPoint: { ...startViewPoint },
      current: { ...startViewPoint },
      rect: this.copyRect(rect),
      view: { ...view },
    };
    this.attachDragListeners();
    this.render();
  }

  private beginPanDrag(event: PointerEvent, rect: RectLike, view: ViewBox): void {
    this.finishDrag();
    this.drag = {
      kind: 'pan',
      startClient: { x: event.clientX, y: event.clientY },
      startView: { x: view.x, y: view.y },
      rect: this.copyRect(rect),
      view: { ...view },
    };
    this.attachDragListeners();
    this.render();
  }

  private attachDragListeners(): void {
    this.dragMove = (moveEvent) => this.onDragMove(moveEvent);
    this.dragUp = (upEvent) => this.onDragEnd(upEvent);
    window.addEventListener('pointermove', this.dragMove);
    window.addEventListener('pointerup', this.dragUp, { once: true });
    window.addEventListener('pointercancel', this.dragUp, { once: true });
  }

  private onDragMove(event: PointerEvent): void {
    const drag = this.drag;
    const cloth = this.cloth;
    if (!drag || !cloth) return;

    if (drag.kind === 'pan') {
      const scale = this.viewScale(drag.rect, drag.view);
      const dx = (event.clientX - drag.startClient.x) / scale;
      const dy = (event.clientY - drag.startClient.y) / scale;
      this.viewBox = {
        x: drag.startView.x - dx,
        y: drag.startView.y - dy,
        w: drag.view.w,
        h: drag.view.h,
      };
      this.viewTouched = true;
      this.render();
      return;
    }

    if (drag.kind === 'marquee') {
      drag.current = this.clientToView(drag.rect, drag.view, event.clientX, event.clientY);
      drag.additive = event.shiftKey;
      this.render();
      return;
    }

    if (!drag.changed) {
      const movedPx = Math.hypot(
        event.clientX - drag.startClient.x,
        event.clientY - drag.startClient.y
      );
      if (movedPx < 2) return;
      if (!drag.editStarted) {
        drag.editStarted = true;
        this.callbacks.onEditStart?.();
      }
      drag.changed = true;
    }

    const p = this.clientToView(drag.rect, drag.view, event.clientX, event.clientY);
    if (drag.kind === 'move') {
      let dx = p.x - drag.startViewPoint.x;
      let dy = p.y - drag.startViewPoint.y;
      let constrainAxis: 'x' | 'y' | null = null;
      if (event.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          dy = 0;
          constrainAxis = 'x';
        } else {
          dx = 0;
          constrainAxis = 'y';
        }
      }
      const snapped = this.softSnapMove(
        drag,
        dx,
        dy,
        this.snapEnabled && !event.ctrlKey && !event.metaKey,
        constrainAxis
      );
      this.snapGuides = snapped.guides;
      const points = drag.startPoints.map((point) => ({ ...point }));
      for (const index of drag.indices) {
        const start = drag.startPoints[index]!;
        points[index] = { x: start.x + snapped.dx, y: start.y + snapped.dy };
      }
      const shape = normalizeClothShape({ points });
      this.cloth = { ...cloth, shape };
      this.callbacks.onShapeChange(cloth.id, shape);
      this.render();
      return;
    }

    this.snapGuides = [];
    const pivot = event.altKey ? drag.center : drag.fixed;
    const size = event.altKey ? drag.centerSize : drag.startSize;
    let sx = size.x === 0 ? 1 : (p.x - pivot.x) / size.x;
    let sy = size.y === 0 ? 1 : (p.y - pivot.y) / size.y;
    if (drag.axis === 'x') sy = 1;
    else if (drag.axis === 'y') sx = 1;
    else if (event.shiftKey) {
      const uniform = Math.abs(sx) >= Math.abs(sy) ? sx : sy;
      sx = uniform;
      sy = uniform;
    }
    const safeSx = Number.isFinite(sx) && Math.abs(sx) > 1e-6 ? sx : Math.sign(sx) || 1e-6;
    const safeSy = Number.isFinite(sy) && Math.abs(sy) > 1e-6 ? sy : Math.sign(sy) || 1e-6;
    const points = drag.startPoints.map((point) => ({ ...point }));
    for (const index of drag.indices) {
      const start = drag.startPoints[index]!;
      points[index] = {
        x: pivot.x + (start.x - pivot.x) * safeSx,
        y: pivot.y + (start.y - pivot.y) * safeSy,
      };
    }
    const shape = normalizeClothShape({ points });
    this.cloth = { ...cloth, shape };
    this.callbacks.onShapeChange(cloth.id, shape);
    this.render();
  }

  private onDragEnd(_event?: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    if (drag.kind === 'marquee') {
      const moved = dist(drag.startViewPoint, drag.current);
      const threshold = 2 / Math.max(this.viewScale(drag.rect, drag.view), 1e-6);
      const cloth = this.cloth;
      if (moved >= threshold && cloth) {
        const hits = this.pointsInRect(
          cloth.shape.points,
          drag.startViewPoint,
          drag.current
        );
        if (drag.additive) {
          for (const index of hits) this.selectedVertices.add(index);
        } else {
          this.selectedVertices = new Set(hits);
        }
      } else if (!drag.additive) {
        this.selectedVertices.clear();
      }
      this.finishDrag();
      this.render();
      return;
    }
    if (drag.kind === 'pan') {
      this.finishDrag();
      this.render();
      return;
    }
    const changed = drag.changed;
    this.finishDrag();
    if (changed) this.callbacks.onEditEnd?.();
    this.render();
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
    this.snapGuides = [];
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (!this.host || !this.cloth) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'v' || key === 'a') {
      event.preventDefault();
      event.stopPropagation();
      this.setTool(key === 'v' ? 'move' : 'add');
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      if (this.selectedVertices.size > 0) this.deleteSelectedVertices();
    }
  }

  private boundsOfPoints(points: readonly Vec2[]): BBox {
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
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }
    return { minX, minY, maxX, maxY };
  }

  /**
   * Soft-snap a dragged point selection toward the other (unselected) points,
   * edge/chord midpoints, and the cloth's horizontal + vertical center lines.
   * Mirrors the main pattern editor's alignment snapping and guide styling.
   */
  private softSnapMove(
    drag: MoveDrag,
    rawDx: number,
    rawDy: number,
    enabled: boolean,
    constrainAxis: 'x' | 'y' | null
  ): { dx: number; dy: number; guides: SnapGuide[] } {
    if (constrainAxis === 'x') rawDy = 0;
    else if (constrainAxis === 'y') rawDx = 0;
    const allowX = constrainAxis !== 'y';
    const allowY = constrainAxis !== 'x';
    if (!enabled || drag.indices.length === 0) {
      return { dx: rawDx, dy: rawDy, guides: [] };
    }

    const points = drag.startPoints;
    const selected = new Set(drag.indices);
    const unselected: Vec2[] = [];
    for (let i = 0; i < points.length; i += 1) {
      if (!selected.has(i)) unselected.push(points[i]!);
    }
    if (unselected.length === 0) {
      return { dx: rawDx, dy: rawDy, guides: [] };
    }

    const box = this.boundsOfPoints(points);
    const center = {
      x: (box.minX + box.maxX) / 2,
      y: (box.minY + box.maxY) / 2,
    };
    const mids: SnapMidTarget[] = [];
    const seenMids = new Set<string>();
    const pushMid = (a: Vec2, b: Vec2, at: Vec2) => {
      const key = `${at.x.toFixed(4)},${at.y.toFixed(4)}`;
      if (seenMids.has(key)) return;
      seenMids.add(key);
      mids.push({ at: { ...at }, a: { ...a }, b: { ...b } });
    };

    const n = points.length;
    for (let i = 0; i < n; i += 1) {
      const j = (i + 1) % n;
      if (selected.has(i) || selected.has(j)) continue;
      const a = points[i]!;
      const b = points[j]!;
      pushMid(a, b, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    for (let i = 0; i < unselected.length; i += 1) {
      for (let j = i + 1; j < unselected.length; j += 1) {
        const a = unselected[i]!;
        const b = unselected[j]!;
        pushMid(a, b, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
    }

    const snapshots = drag.indices.map((index) => {
      const start = points[index]!;
      return {
        start,
        cx: start.x + rawDx,
        cy: start.y + rawDy,
      };
    });
    const threshold = 9 / Math.max(this.viewScale(drag.rect, drag.view), 1e-6);

    let bestMidDist = threshold;
    let bestMid: SnapMidTarget | null = null;
    let midAdjX = 0;
    let midAdjY = 0;
    for (const s of snapshots) {
      for (const m of mids) {
        const d = Math.hypot(s.cx - m.at.x, s.cy - m.at.y);
        if (d < bestMidDist) {
          bestMidDist = d;
          midAdjX = m.at.x - s.cx;
          midAdjY = m.at.y - s.cy;
          bestMid = m;
        }
      }
    }
    if (bestMid && !constrainAxis) {
      return {
        dx: rawDx + midAdjX,
        dy: rawDy + midAdjY,
        guides: [
          {
            kind: 'mid',
            at: { ...bestMid.at },
            a: { ...bestMid.a },
            b: { ...bestMid.b },
          },
        ],
      };
    }

    type AxisTarget = { at: number; ref: Vec2 | null; center: boolean };
    const xTargets: AxisTarget[] = [];
    const yTargets: AxisTarget[] = [];
    for (const point of unselected) {
      xTargets.push({ at: point.x, ref: point, center: false });
      yTargets.push({ at: point.y, ref: point, center: false });
    }
    for (const mid of mids) {
      xTargets.push({ at: mid.at.x, ref: mid.at, center: false });
      yTargets.push({ at: mid.at.y, ref: mid.at, center: false });
    }
    xTargets.push({ at: center.x, ref: null, center: true });
    yTargets.push({ at: center.y, ref: null, center: true });

    let bestAbsDx = threshold;
    let snapAdjX = 0;
    let bestAbsDy = threshold;
    let snapAdjY = 0;
    for (const s of snapshots) {
      for (const target of xTargets) {
        const adx = Math.abs(s.cx - target.at);
        if (adx < bestAbsDx) {
          bestAbsDx = adx;
          snapAdjX = target.at - s.cx;
        }
      }
      for (const target of yTargets) {
        const ady = Math.abs(s.cy - target.at);
        if (ady < bestAbsDy) {
          bestAbsDy = ady;
          snapAdjY = target.at - s.cy;
        }
      }
    }
    const dx = allowX ? rawDx + (bestAbsDx < threshold ? snapAdjX : 0) : 0;
    const dy = allowY ? rawDy + (bestAbsDy < threshold ? snapAdjY : 0) : 0;

    const eps = Math.max(1e-4, threshold * 0.05);
    const guides: SnapGuide[] = [];
    const seenAxes = new Set<string>();
    for (const s of snapshots) {
      const mx = s.start.x + dx;
      const my = s.start.y + dy;
      if (allowX) {
        if (Math.abs(mx - center.x) <= eps) {
          const key = `cx:${center.x.toFixed(4)}`;
          if (!seenAxes.has(key)) {
            seenAxes.add(key);
            guides.push({
              kind: 'axis',
              axis: 'x',
              at: center.x,
              from: Math.min(box.minY, my),
              to: Math.max(box.maxY, my),
              center: true,
            });
          }
        } else {
          for (const target of xTargets) {
            if (target.center || !target.ref) continue;
            if (Math.abs(mx - target.at) > eps) continue;
            const key = `x:${target.at.toFixed(4)}:${Math.min(my, target.ref.y).toFixed(
              3
            )}:${Math.max(my, target.ref.y).toFixed(3)}`;
            if (seenAxes.has(key)) continue;
            seenAxes.add(key);
            guides.push({
              kind: 'axis',
              axis: 'x',
              at: target.at,
              from: my,
              to: target.ref.y,
            });
          }
        }
      }
      if (allowY) {
        if (Math.abs(my - center.y) <= eps) {
          const key = `cy:${center.y.toFixed(4)}`;
          if (!seenAxes.has(key)) {
            seenAxes.add(key);
            guides.push({
              kind: 'axis',
              axis: 'y',
              at: center.y,
              from: Math.min(box.minX, mx),
              to: Math.max(box.maxX, mx),
              center: true,
            });
          }
        } else {
          for (const target of yTargets) {
            if (target.center || !target.ref) continue;
            if (Math.abs(my - target.at) > eps) continue;
            const key = `y:${target.at.toFixed(4)}:${Math.min(mx, target.ref.x).toFixed(
              3
            )}:${Math.max(mx, target.ref.x).toFixed(3)}`;
            if (seenAxes.has(key)) continue;
            seenAxes.add(key);
            guides.push({
              kind: 'axis',
              axis: 'y',
              at: target.at,
              from: mx,
              to: target.ref.x,
            });
          }
        }
      }
    }
    return { dx, dy, guides };
  }

  /** Edge length labels, placed just outside each side like the pattern editor. */
  private edgeLabelsHtml(
    points: readonly Vec2[],
    unit: UnitDisplay,
    maxView: number
  ): string {
    if (points.length < 2) return '';
    const poly = points.map((point) => ({ ...point }));
    const labelFont = maxView * 0.016;
    const labelHeight = labelFont * 1.25;
    const outset = maxView * 0.02;
    type Candidate = {
      index: number;
      length: number;
      text: string;
      mx: number;
      my: number;
      nx: number;
      ny: number;
      w: number;
    };
    const candidates: Candidate[] = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      const length = dist(a, b);
      if (length <= 1e-6) continue;
      const text = formatLength(length, unit, 1);
      let nx = -(b.y - a.y);
      let ny = b.x - a.x;
      const span = Math.hypot(nx, ny) || 1;
      nx /= span;
      ny /= span;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const probe = Math.max(maxView * 0.003, length * 0.01);
      if (pointInPolygon({ x: mx + nx * probe, y: my + ny * probe }, poly)) {
        nx = -nx;
        ny = -ny;
      }
      candidates.push({
        index: i,
        length,
        text,
        mx,
        my,
        nx,
        ny,
        w: text.length * labelFont * 0.62,
      });
    }
    candidates.sort((a, b) => b.length - a.length);
    const placed: Array<Candidate & { x: number; y: number }> = [];
    const boxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    const isClear = (x: number, y: number, candidate: Candidate): boolean => {
      const box = {
        x0: x - candidate.w / 2,
        y0: y - labelHeight / 2,
        x1: x + candidate.w / 2,
        y1: y + labelHeight / 2,
      };
      return !boxes.some(
        (b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0
      );
    };
    const claim = (x: number, y: number, candidate: Candidate): void => {
      boxes.push({
        x0: x - candidate.w / 2,
        y0: y - labelHeight / 2,
        x1: x + candidate.w / 2,
        y1: y + labelHeight / 2,
      });
      placed.push({ ...candidate, x, y });
    };
    for (const candidate of candidates) {
      let placedAt: { x: number; y: number } | null = null;
      for (const step of [1, 1.8, 2.6, 3.4]) {
        const x = candidate.mx + candidate.nx * outset * step;
        const y = candidate.my + candidate.ny * outset * step;
        if (!isClear(x, y, candidate)) continue;
        placedAt = { x, y };
        break;
      }
      if (placedAt) claim(placedAt.x, placedAt.y, candidate);
      else {
        claim(
          candidate.mx + candidate.nx * outset * 3.4,
          candidate.my + candidate.ny * outset * 3.4,
          candidate
        );
      }
    }
    placed.sort((a, b) => a.index - b.index);
    return placed
      .map(
        (label) =>
          `<text class="pattern-length cloth-edge-length" data-cloth-edge-length="${
            label.index
          }" x="${label.x}" y="${label.y}" font-size="${labelFont}"
            text-anchor="middle" dominant-baseline="middle" pointer-events="none">${escapeHtml(
              label.text
            )}</text>`
      )
      .join('');
  }

  private snapGuidesHtml(maxView: number): string {
    if (this.snapGuides.length === 0) return '';
    const dashOn = maxView * 0.008;
    const dashOff = maxView * 0.006;
    const parts: string[] = [];
    for (const guide of this.snapGuides) {
      if (guide.kind === 'mid') {
        parts.push(
          `<line class="pattern-snap-guide pattern-snap-guide-mid" data-cloth-snap-guide="mid-stub"
            x1="${guide.a.x}" y1="${guide.a.y}" x2="${guide.at.x}" y2="${guide.at.y}"
            stroke-width="1.5" vector-effect="non-scaling-stroke"
            stroke-dasharray="${dashOn} ${dashOff}" pointer-events="none" />`
        );
        parts.push(
          `<line class="pattern-snap-guide pattern-snap-guide-mid" data-cloth-snap-guide="mid-stub"
            x1="${guide.b.x}" y1="${guide.b.y}" x2="${guide.at.x}" y2="${guide.at.y}"
            stroke-width="1.5" vector-effect="non-scaling-stroke"
            stroke-dasharray="${dashOn} ${dashOff}" pointer-events="none" />`
        );
        parts.push(
          `<circle class="pattern-snap-mid-mark" data-cloth-snap-guide="mid"
            cx="${guide.at.x}" cy="${guide.at.y}" r="${maxView * 0.006}" pointer-events="none" />`
        );
        continue;
      }
      const min = Math.min(guide.from, guide.to);
      const max = Math.max(guide.from, guide.to);
      if (guide.axis === 'x') {
        parts.push(
          `<line class="pattern-snap-guide${
            guide.center ? ' pattern-snap-guide-center' : ''
          }" data-cloth-snap-guide="x"${guide.center ? ' data-cloth-snap-center="x"' : ''}
            x1="${guide.at}" x2="${guide.at}" y1="${min}" y2="${max}"
            stroke-width="1.5" vector-effect="non-scaling-stroke"
            stroke-dasharray="${dashOn} ${dashOff}" pointer-events="none" />`
        );
      } else {
        parts.push(
          `<line class="pattern-snap-guide${
            guide.center ? ' pattern-snap-guide-center' : ''
          }" data-cloth-snap-guide="y"${guide.center ? ' data-cloth-snap-center="y"' : ''}
            x1="${min}" x2="${max}" y1="${guide.at}" y2="${guide.at}"
            stroke-width="1.5" vector-effect="non-scaling-stroke"
            stroke-dasharray="${dashOn} ${dashOff}" pointer-events="none" />`
        );
      }
    }
    return parts.join('');
  }

  private copyRect(rect: RectLike): RectLike {
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }

  private parseScaleHandle(value: string | undefined): ScaleHandle | null {
    if (!value) return null;
    return value === 'nw' ||
      value === 'ne' ||
      value === 'sw' ||
      value === 'se' ||
      value === 'n' ||
      value === 's' ||
      value === 'w' ||
      value === 'e'
      ? value
      : null;
  }

  private selectionBoxFor(
    points: readonly Vec2[],
    indices: readonly number[],
    view: ViewBox
  ): BBox | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const index of indices) {
      const point = points[index];
      if (!point) continue;
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
    const pad = Math.max(view.w, view.h, 1) * 0.012;
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    };
  }

  private pointInBox(p: Vec2, box: BBox): boolean {
    return p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
  }

  private pointsInRect(points: readonly Vec2[], a: Vec2, b: Vec2): number[] {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    const hits: number[] = [];
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i]!;
      if (point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY) {
        hits.push(i);
      }
    }
    return hits;
  }

  private scaleFixedPoint(box: BBox, handle: ScaleHandle): Vec2 {
    const midX = (box.minX + box.maxX) / 2;
    const midY = (box.minY + box.maxY) / 2;
    switch (handle) {
      case 'nw':
        return { x: box.maxX, y: box.maxY };
      case 'ne':
        return { x: box.minX, y: box.maxY };
      case 'sw':
        return { x: box.maxX, y: box.minY };
      case 'se':
        return { x: box.minX, y: box.minY };
      case 'n':
        return { x: midX, y: box.maxY };
      case 's':
        return { x: midX, y: box.minY };
      case 'w':
        return { x: box.maxX, y: midY };
      case 'e':
        return { x: box.minX, y: midY };
    }
  }

  private scaleHandleCentre(box: BBox, handle: ScaleHandle): Vec2 {
    const midX = (box.minX + box.maxX) / 2;
    const midY = (box.minY + box.maxY) / 2;
    switch (handle) {
      case 'nw':
        return { x: box.minX, y: box.minY };
      case 'ne':
        return { x: box.maxX, y: box.minY };
      case 'sw':
        return { x: box.minX, y: box.maxY };
      case 'se':
        return { x: box.maxX, y: box.maxY };
      case 'n':
        return { x: midX, y: box.minY };
      case 's':
        return { x: midX, y: box.maxY };
      case 'w':
        return { x: box.minX, y: midY };
      case 'e':
        return { x: box.maxX, y: midY };
    }
  }

  private scaleAxisForHandle(handle: ScaleHandle): 'both' | 'x' | 'y' {
    if (handle === 'n' || handle === 's') return 'y';
    if (handle === 'e' || handle === 'w') return 'x';
    return 'both';
  }

  private zoomByFactor(factor: number): void {
    if (this.drag) return;
    const svg = this.host?.querySelector<SVGSVGElement>('.cloth-node-shape-svg');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    this.zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor, rect, this.view);
  }

  private fitView(): void {
    this.finishDrag();
    this.viewTouched = false;
    this.viewBox = null;
    this.render();
  }

  private onWheel(event: WheelEvent): void {
    if (!this.host || !this.cloth || this.drag) return;
    if (event.deltaY === 0) return;
    const svg = this.host.querySelector<SVGSVGElement>('.cloth-node-shape-svg');
    if (!svg) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = svg.getBoundingClientRect();
    this.zoomAt(event.clientX, event.clientY, event.deltaY > 0 ? 1.12 : 0.89, rect, this.view);
  }

  private zoomAt(
    clientX: number,
    clientY: number,
    factor: number,
    rect: RectLike,
    view: ViewBox
  ): void {
    const cloth = this.cloth;
    if (!cloth) return;
    if (rect.width < 1 || rect.height < 1) return;
    const fit = this.shapeViewFor(cloth);
    const minW = fit.w / MAX_ZOOM_FACTOR;
    const maxW = fit.w / MIN_ZOOM_FACTOR;
    const nextW = Math.min(maxW, Math.max(minW, view.w * factor));
    const ratio = nextW / view.w;
    if (Math.abs(ratio - 1) < 1e-6) return;
    const p = this.clientToView(rect, view, clientX, clientY);
    this.viewBox = {
      x: view.x + (p.x - view.x) * (1 - ratio),
      y: view.y + (p.y - view.y) * (1 - ratio),
      w: nextW,
      h: view.h * ratio,
    };
    this.viewTouched = true;
    this.render();
  }

  private vertexIndexAt(p: Vec2, points: readonly Vec2[], radius: number): number | null {
    let best: { index: number; dist: number } | null = null;
    for (let i = 0; i < points.length; i += 1) {
      const d = dist(p, points[i]!);
      if (d <= radius && (!best || d < best.dist)) best = { index: i, dist: d };
    }
    return best ? best.index : null;
  }

  private nearestEdge(
    p: Vec2,
    points: readonly Vec2[]
  ): { index: number; point: Vec2; dist: number } | null {
    if (points.length < 2) return null;
    let best: { index: number; point: Vec2; dist: number } | null = null;
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      const hit = closestPointOnSegment(p, a, b);
      if (!best || hit.dist < best.dist) {
        best = { index: i, point: hit.point, dist: hit.dist };
      }
    }
    return best;
  }

  private viewScale(rect: RectLike, view: ViewBox): number {
    if (rect.width < 1 || rect.height < 1) return 1;
    return Math.min(rect.width / view.w, rect.height / view.h) || 1;
  }

  private clientToView(rect: RectLike, view: ViewBox, clientX: number, clientY: number): Vec2 {
    if (rect.width < 1 || rect.height < 1) return { x: view.x, y: view.y };
    const scale = Math.min(rect.width / view.w, rect.height / view.h) || 1;
    const offsetX = (rect.width - view.w * scale) / 2;
    const offsetY = (rect.height - view.h * scale) / 2;
    return {
      x: view.x + (clientX - rect.left - offsetX) / scale,
      y: view.y + (clientY - rect.top - offsetY) / scale,
    };
  }
}
