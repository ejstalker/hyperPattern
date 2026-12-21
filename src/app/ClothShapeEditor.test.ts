import { describe, expect, it, vi } from 'vitest';
import { ClothShapeEditor } from './ClothShapeEditor';
import { DEFAULT_FABRIC_LIBRARY, FabricLibrary } from '../fabrics/library';
import { createClothAsset, createRectClothShape } from '../cloth/cloth';
import type { ClothAsset, ClothShape } from '../project/types';

function setup(cloth?: ClothAsset) {
  const asset =
    cloth ??
    createClothAsset('Scrap', {
      id: 'cloth_1',
      fabricId: 'silk-ivory',
      shape: createRectClothShape(50, 40),
    });
  const cloths = [asset];
  const host = document.createElement('div');
  document.body.appendChild(host);
  const onEditStart = vi.fn();
  const onShapeChange = vi.fn((_id: string, shape: ClothShape) => {
    cloths[0]!.shape = shape;
  });
  const editor = new ClothShapeEditor({
    getFabrics: () => new FabricLibrary(DEFAULT_FABRIC_LIBRARY),
    getUnit: () => 'cm',
    onEditStart,
    onShapeChange,
  });
  editor.mount(host, asset);
  return { host, cloths, onEditStart, onShapeChange, editor };
}

function viewBox(svg: SVGSVGElement): { x: number; y: number; w: number; h: number } {
  const [x, y, w, h] = svg
    .getAttribute('viewBox')!
    .split(' ')
    .map((value) => Number(value));
  return { x: x!, y: y!, w: w!, h: h! };
}

function matchRect(host: HTMLElement): SVGSVGElement {
  const svg = host.querySelector<SVGSVGElement>('.cloth-node-shape-svg')!;
  const view = viewBox(svg);
  const rect = {
    left: 0,
    top: 0,
    width: view.w,
    height: view.h,
    right: view.w,
    bottom: view.h,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  };
  Object.defineProperty(svg, 'getBoundingClientRect', { value: () => rect });
  return svg;
}

function clientForView(view: { x: number; y: number }, x: number, y: number) {
  return { x: x - view.x, y: y - view.y };
}

describe('ClothShapeEditor', () => {
  it('renders the pattern-style Move/Add tools and the cloth texture inside the polygon', () => {
    const cloth = createClothAsset('Printed', {
      id: 'cloth_1',
      fabricId: 'silk-ivory',
      albedoImage: 'data:image/png;base64,abc',
      albedoImageName: 'print.png',
      shape: createRectClothShape(50, 40),
    });
    const { host, editor } = setup(cloth);

    expect(host.querySelector('[data-cloth-shape-tool="move"]')).toBeTruthy();
    expect(host.querySelector('[data-cloth-shape-tool="add"]')).toBeTruthy();
    expect(host.querySelector('[data-cloth-shape-tool="move"]')!.classList.contains('active')).toBe(
      true
    );
    const image = host.querySelector<SVGImageElement>('image.cloth-preview-texture');
    expect(image?.getAttribute('href')).toBe('data:image/png;base64,abc');
    expect(image?.getAttribute('clip-path')).toContain('cloth-shape-clip-');
    expect(host.querySelectorAll('.cloth-shape-vertex')).toHaveLength(4);

    (host.querySelector('[data-cloth-shape-tool="add"]') as HTMLButtonElement).click();
    expect(editor.currentTool()).toBe('add');
    expect(host.querySelector('[data-cloth-shape-tool="add"]')!.classList.contains('active')).toBe(
      true
    );

    editor.detach();
    host.remove();
  });

  it('drags a point with the Move tool and moves the whole cloth from its interior', () => {
    const { host, cloths, editor, onEditStart, onShapeChange } = setup();
    const svg = matchRect(host);
    const view = viewBox(svg);
    const start = clientForView(view, 0, 0);
    svg
      .querySelector('[data-cloth-vertex="0"]')!
      .dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: start.x,
          clientY: start.y,
        })
      );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        clientX: start.x + 12,
        clientY: start.y + 10,
      })
    );
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));

    expect(onEditStart).toHaveBeenCalledTimes(1);
    expect(onShapeChange).toHaveBeenCalled();
    expect(cloths[0]!.shape.points[0]).toEqual({ x: 12, y: 10 });

    // Dragging the body carries the whole polygon rather than one point.
    const nextSvg = matchRect(host);
    const nextView = viewBox(nextSvg);
    const inside = clientForView(nextView, 25, 25);
    nextSvg.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: inside.x,
        clientY: inside.y,
      })
    );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        clientX: inside.x + 4,
        clientY: inside.y + 6,
      })
    );
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));

    expect(cloths[0]!.shape.points.map((point) => ({ ...point }))).toEqual([
      { x: 16, y: 16 },
      { x: 54, y: 6 },
      { x: 54, y: 46 },
      { x: 4, y: 46 },
    ]);

    editor.detach();
    host.remove();
  });

  it('inserts a point on an edge with Add and deletes the selected point with Delete', () => {
    const { host, cloths, editor, onEditStart, onShapeChange } = setup();
    const svg = matchRect(host);
    const view = viewBox(svg);
    const add = host.querySelector('[data-cloth-shape-tool="add"]') as HTMLButtonElement;
    add.click();

    const edgePoint = clientForView(view, 25, 0);
    const freshSvg = host.querySelector<SVGSVGElement>('.cloth-node-shape-svg')!;
    Object.defineProperty(freshSvg, 'getBoundingClientRect', {
      value: svg.getBoundingClientRect.bind(svg),
    });
    freshSvg.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: edgePoint.x,
        clientY: edgePoint.y,
      })
    );
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));

    expect(cloths[0]!.shape.points).toHaveLength(5);
    expect(cloths[0]!.shape.points[1]).toEqual({ x: 25, y: 0 });
    expect(onEditStart).toHaveBeenCalledTimes(1);
    expect(onShapeChange).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(cloths[0]!.shape.points).toHaveLength(4);
    expect(onEditStart).toHaveBeenCalledTimes(2);
    expect(onShapeChange).toHaveBeenCalledTimes(2);

    // V and A switch tools like the pattern editor's rail.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true }));
    expect(editor.currentTool()).toBe('move');

    editor.detach();
    host.remove();
  });

  it('multi-selects points with Shift and scales them from the selection box handles', () => {
    const { host, cloths, editor, onEditStart, onShapeChange } = setup();

    const clickVertex = (index: number, shiftKey: boolean) => {
      const svg = matchRect(host);
      const view = viewBox(svg);
      const point = cloths[0]!.shape.points[index]!;
      const client = clientForView(view, point.x, point.y);
      svg.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: client.x,
          clientY: client.y,
          shiftKey,
        })
      );
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, shiftKey }));
    };

    clickVertex(0, false);
    clickVertex(1, true);
    expect(
      Array.from(host.querySelectorAll('.cloth-shape-vertex')).map((el) =>
        el.classList.contains('selected')
      )
    ).toEqual([true, true, false, false]);
    expect(host.querySelector('.pattern-selection-box')).toBeTruthy();
    expect(host.querySelectorAll('.pattern-scale-handle')).toHaveLength(8);

    const svg = matchRect(host);
    const view = viewBox(svg);
    const handle = svg.querySelector<SVGRectElement>('[data-cloth-scale-handle="ne"]')!;
    const handleX =
      Number(handle.getAttribute('x')) + Number(handle.getAttribute('width')) / 2;
    const handleY =
      Number(handle.getAttribute('y')) + Number(handle.getAttribute('height')) / 2;
    const start = clientForView(view, handleX, handleY);
    const box = host.querySelector<SVGRectElement>('.pattern-selection-box')!;
    const boxWidth = Number(box.getAttribute('width'));
    handle.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: start.x,
        clientY: start.y,
      })
    );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        clientX: start.x + boxWidth,
        clientY: start.y,
      })
    );
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));

    expect(onEditStart).toHaveBeenCalledTimes(1);
    expect(onShapeChange).toHaveBeenCalledTimes(1);
    const points = cloths[0]!.shape.points;
    expect(points[1]!.x - points[0]!.x).toBeCloseTo(100, 5);
    expect(points[0]!.y).toBeCloseTo(0, 5);
    expect(points[1]!.y).toBeCloseTo(0, 5);
    // Unselected points stay put.
    expect(points[2]).toEqual({ x: 50, y: 40 });
    expect(points[3]).toEqual({ x: 0, y: 40 });

    editor.detach();
    host.remove();
  });

  it('draws a marquee on empty canvas to select the points inside it', () => {
    const { host, editor } = setup();
    const svg = matchRect(host);
    const view = viewBox(svg);
    const start = clientForView(view, -7.5, -7.5);
    const end = clientForView(view, 55, 3);
    svg.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: start.x,
        clientY: start.y,
      })
    );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        clientX: end.x,
        clientY: end.y,
      })
    );
    expect(host.querySelector('.pattern-marquee')).toBeTruthy();
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));

    expect(
      Array.from(host.querySelectorAll('.cloth-shape-vertex')).map((el) =>
        el.classList.contains('selected')
      )
    ).toEqual([true, true, false, false]);
    expect(host.querySelector('.pattern-selection-box')).toBeTruthy();

    editor.detach();
    host.remove();
  });

  it('zooms about the pointer, pans with the middle button and fits the view', () => {
    const { host, cloths, editor } = setup();
    const original = cloths[0]!.shape.points.map((point) => ({ ...point }));
    const svg = matchRect(host);
    const fitView = viewBox(svg);
    const rect = svg.getBoundingClientRect();
    svg.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: -100,
        clientX: rect.width / 2,
        clientY: rect.height / 2,
      })
    );

    const zoomedSvg = host.querySelector<SVGSVGElement>('.cloth-node-shape-svg')!;
    const zoomed = viewBox(zoomedSvg);
    expect(zoomed.w).toBeLessThan(fitView.w);
    expect(zoomed.h).toBeLessThan(fitView.h);
    expect(host.querySelector('[data-cloth-zoom-readout]')!.textContent).not.toBe('100%');
    expect(cloths[0]!.shape.points).toEqual(original);

    const panSvg = matchRect(host);
    const beforePan = viewBox(panSvg);
    const panRect = panSvg.getBoundingClientRect();
    panSvg.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 1,
        clientX: panRect.width / 2,
        clientY: panRect.height / 2,
      })
    );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        clientX: panRect.width / 2 + 30,
        clientY: panRect.height / 2 + 15,
      })
    );
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    const afterPan = viewBox(host.querySelector<SVGSVGElement>('.cloth-node-shape-svg')!);
    expect(afterPan.x).toBeCloseTo(beforePan.x - 30, 5);
    expect(afterPan.y).toBeCloseTo(beforePan.y - 15, 5);
    expect(afterPan.w).toBeCloseTo(beforePan.w, 5);
    expect(cloths[0]!.shape.points).toEqual(original);

    (host.querySelector('[data-cloth-zoom="fit"]') as HTMLButtonElement).click();
    const fitted = viewBox(host.querySelector<SVGSVGElement>('.cloth-node-shape-svg')!);
    expect(fitted.w).toBeCloseTo(fitView.w, 5);
    expect(host.querySelector('[data-cloth-zoom-readout]')!.textContent).toBe('100%');

    matchRect(host);
    (host.querySelector('[data-cloth-zoom="in"]') as HTMLButtonElement).click();
    const zoomedIn = viewBox(host.querySelector<SVGSVGElement>('.cloth-node-shape-svg')!);
    expect(zoomedIn.w).toBeLessThan(fitView.w);

    editor.detach();
    host.remove();
  });

  it('shows edge length measurements on every cloth segment', () => {
    const { host, editor } = setup();
    const labels = Array.from(host.querySelectorAll<SVGTextElement>('.pattern-length'));
    expect(labels).toHaveLength(4);
    expect(labels.map((label) => label.textContent)).toEqual([
      '50.0 cm',
      '40.0 cm',
      '50.0 cm',
      '40.0 cm',
    ]);
    expect(labels.map((label) => label.dataset.clothEdgeLength)).toEqual(['0', '1', '2', '3']);

    editor.detach();
    host.remove();
  });

  it('snaps a moved point into line with another point and draws an alignment guide', () => {
    const { host, cloths, editor } = setup();
    const svg = matchRect(host);
    const view = viewBox(svg);
    const start = clientForView(view, 0, 0);
    svg
      .querySelector('[data-cloth-vertex="0"]')!
      .dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: start.x,
          clientY: start.y,
        })
      );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        clientX: start.x + 49.2,
        clientY: start.y + 10,
      })
    );

    expect(cloths[0]!.shape.points[0]).toEqual({ x: 50, y: 10 });
    const guides = Array.from(host.querySelectorAll<SVGLineElement>('[data-cloth-snap-guide="x"]'));
    expect(guides.length).toBeGreaterThan(0);
    expect(Number(guides[0]!.getAttribute('x1'))).toBeCloseTo(50, 5);

    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(host.querySelector('.pattern-snap-guide')).toBeFalsy();

    editor.detach();
    host.remove();
  });

  it('snaps to the cloth center lines and pair midpoints with guides', () => {
    const center = setup();
    const centerSvg = matchRect(center.host);
    const centerView = viewBox(centerSvg);
    const centerStart = clientForView(centerView, 0, 0);
    centerSvg
      .querySelector('[data-cloth-vertex="0"]')!
      .dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: centerStart.x,
          clientY: centerStart.y,
        })
      );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        clientX: centerStart.x + 24.4,
        clientY: centerStart.y + 10,
      })
    );
    expect(center.cloths[0]!.shape.points[0]).toEqual({ x: 25, y: 10 });
    expect(center.host.querySelector('[data-cloth-snap-center="x"]')).toBeTruthy();
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    center.editor.detach();
    center.host.remove();

    const mid = setup();
    const midSvg = matchRect(mid.host);
    const midView = viewBox(midSvg);
    const midStart = clientForView(midView, 0, 0);
    midSvg
      .querySelector('[data-cloth-vertex="0"]')!
      .dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: midStart.x,
          clientY: midStart.y,
        })
      );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        clientX: midStart.x + 24.6,
        clientY: midStart.y + 20.3,
      })
    );
    expect(mid.cloths[0]!.shape.points[0]).toEqual({ x: 25, y: 20 });
    expect(mid.host.querySelector('.pattern-snap-mid-mark')).toBeTruthy();
    expect(mid.host.querySelectorAll('.pattern-snap-guide-mid')).toHaveLength(2);
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    mid.editor.detach();
    mid.host.remove();
  });

  it('bypasses snapping with Ctrl/Cmd and toggles the Snap button', () => {
    const { host, cloths, editor } = setup();
    const svg = matchRect(host);
    const view = viewBox(svg);
    const start = clientForView(view, 0, 0);
    svg
      .querySelector('[data-cloth-vertex="0"]')!
      .dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: start.x,
          clientY: start.y,
        })
      );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        ctrlKey: true,
        clientX: start.x + 24.6,
        clientY: start.y + 20.3,
      })
    );
    expect(cloths[0]!.shape.points[0]!.x).toBeCloseTo(24.6, 5);
    expect(cloths[0]!.shape.points[0]!.y).toBeCloseTo(20.3, 5);
    expect(host.querySelector('.pattern-snap-guide')).toBeFalsy();
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));

    const snapButton = host.querySelector<HTMLButtonElement>('[data-cloth-snap]')!;
    expect(snapButton.getAttribute('aria-pressed')).toBe('true');
    snapButton.click();
    const toggled = host.querySelector<HTMLButtonElement>('[data-cloth-snap]')!;
    expect(toggled.getAttribute('aria-pressed')).toBe('false');
    expect(toggled.classList.contains('active')).toBe(false);

    editor.detach();
    host.remove();
  });
});
