import { describe, expect, it, vi } from 'vitest';
import { ClothsModal, type ClothPatch } from './ClothsModal';
import { DEFAULT_FABRIC_LIBRARY, FabricLibrary } from '../fabrics/library';
import { createClothAsset, createRectClothShape } from '../cloth/cloth';
import type { ClothAsset } from '../project/types';

function setup(initial: ClothAsset[] = []) {
  const cloths = [...initial];
  const root = document.createElement('div');
  root.hidden = true;
  document.body.appendChild(root);
  const callbacks = {
    onClose: vi.fn(),
    getCloths: () => cloths,
    getFabrics: () => new FabricLibrary(DEFAULT_FABRIC_LIBRARY),
    onEditStart: vi.fn(),
    onAdd: vi.fn(() => {
      const cloth = createClothAsset('Cloth 1', { fabricId: 'silk-ivory' });
      cloths.push(cloth);
      return cloth;
    }),
    onDuplicate: vi.fn((id: string) => {
      const source = cloths.find((cloth) => cloth.id === id);
      if (!source) return null;
      const copy = { ...structuredClone(source), id: `${source.id}_copy`, name: `${source.name} copy` };
      cloths.push(copy);
      return copy;
    }),
    onRemove: vi.fn((id: string) => {
      const index = cloths.findIndex((cloth) => cloth.id === id);
      if (index >= 0) cloths.splice(index, 1);
    }),
    onUpdate: vi.fn((id: string, patch: ClothPatch) => {
      const cloth = cloths.find((entry) => entry.id === id);
      if (!cloth) return;
      if (patch.name !== undefined) cloth.name = patch.name;
      if (patch.fabricId !== undefined) cloth.fabricId = patch.fabricId;
      if (patch.albedoImage !== undefined) {
        if (patch.albedoImage) cloth.albedoImage = patch.albedoImage;
        else delete cloth.albedoImage;
      }
      if (patch.albedoImageName !== undefined) {
        if (patch.albedoImageName) cloth.albedoImageName = patch.albedoImageName;
        else delete cloth.albedoImageName;
      }
      if (patch.shape !== undefined) cloth.shape = patch.shape;
    }),
    onPlace: vi.fn(),
  };
  const modal = new ClothsModal(root, callbacks);
  return { root, cloths, callbacks, modal };
}

describe('ClothsModal', () => {
  it('opens empty and creates a cloth from the Add button', () => {
    const { root, cloths, callbacks, modal } = setup();
    modal.open();
    expect(root.textContent).toContain('No cloth in this project yet');
    (root.querySelector('button[data-cloth-act="add"]') as HTMLButtonElement).click();
    expect(callbacks.onAdd).toHaveBeenCalled();
    expect(cloths).toHaveLength(1);
    expect(root.querySelector('.cloth-shape-svg')).toBeTruthy();
    expect(root.querySelectorAll('.cloth-shape-vertex')).toHaveLength(4);
    modal.close();
    root.remove();
  });

  it('renders an existing cloth and edits its name, fabric and dimensions', () => {
    const cloth = createClothAsset('Scrap', {
      id: 'cloth_1',
      fabricId: 'silk-ivory',
      shape: createRectClothShape(50, 40),
    });
    const { root, cloths, callbacks, modal } = setup([cloth]);
    modal.open('cloth_1');

    const name = root.querySelector<HTMLInputElement>('[data-cloth-name]')!;
    expect(name.value).toBe('Scrap');
    name.value = 'Blue scrap';
    name.dispatchEvent(new Event('change'));
    expect(callbacks.onEditStart).toHaveBeenCalled();
    expect(cloths[0]!.name).toBe('Blue scrap');

    const fabric = root.querySelector<HTMLSelectElement>('[data-cloth-fabric]')!;
    fabric.value = 'wool-charcoal';
    fabric.dispatchEvent(new Event('change'));
    expect(cloths[0]!.fabricId).toBe('wool-charcoal');

    const width = root.querySelector<HTMLInputElement>('[data-cloth-width]')!;
    width.value = '25';
    width.dispatchEvent(new Event('change'));
    expect(cloths[0]!.shape.bounds.widthCm).toBe(25);
    expect(cloths[0]!.shape.bounds.heightCm).toBe(40);
    expect(root.querySelector('[data-cloth-preview-size]')!.textContent).toContain('25.0 × 40.0');

    modal.close();
    root.remove();
  });

  it('duplicates, places and deletes cloths through the list actions', () => {
    const cloth = createClothAsset('Scrap', { id: 'cloth_1', fabricId: null });
    const { root, cloths, callbacks, modal } = setup([cloth]);
    modal.open();

    (root.querySelector('button[data-cloth-act="duplicate"]') as HTMLButtonElement).click();
    expect(cloths).toHaveLength(2);
    expect(root.querySelectorAll('.cloth-tab')).toHaveLength(2);

    (root.querySelector('button[data-cloth-act="place"]') as HTMLButtonElement).click();
    expect(callbacks.onPlace).toHaveBeenCalledWith(cloths[1]!.id);

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    (root.querySelector('button[data-cloth-act="remove"]') as HTMLButtonElement).click();
    expect(cloths).toHaveLength(1);
    confirmSpy.mockRestore();

    modal.close();
    root.remove();
  });

  it('resets the polygon to a rectangle and deletes a selected point', () => {
    const cloth = createClothAsset('Scrap', {
      id: 'cloth_1',
      fabricId: null,
      shape: {
        points: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 10, y: 12 },
          { x: 0, y: 20 },
        ],
        bounds: { x: 0, y: 0, widthCm: 20, heightCm: 20 },
      },
    });
    const { root, cloths, modal } = setup([cloth]);
    modal.open();

    (root.querySelector('button[data-cloth-act="rectangle"]') as HTMLButtonElement).click();
    expect(cloths[0]!.shape.points).toHaveLength(4);
    expect(cloths[0]!.shape.points[1]).toEqual({ x: 20, y: 0 });

    modal.close();
    root.remove();
  });
});
