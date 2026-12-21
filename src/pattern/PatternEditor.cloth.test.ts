import { describe, expect, it } from 'vitest';
import { PatternEditor } from './PatternEditor';
import { DEFAULT_FABRIC_LIBRARY, FabricLibrary } from '../fabrics/library';
import { createClothAsset, createRectClothShape } from '../cloth/cloth';
import type { ClothAsset, PatternDocument } from '../project/types';

function squarePiece(): PatternDocument {
  return {
    id: 'pattern',
    name: 'Garment',
    pieces: [
      {
        id: 'piece',
        name: 'Front',
        closed: true,
        points: [
          { id: 'a', anchor: { x: -20, y: -20 }, handleIn: null, handleOut: null },
          { id: 'b', anchor: { x: 20, y: -20 }, handleIn: null, handleOut: null },
          { id: 'c', anchor: { x: 20, y: 20 }, handleIn: null, handleOut: null },
          { id: 'd', anchor: { x: -20, y: 20 }, handleIn: null, handleOut: null },
        ],
      },
    ],
    seams: [],
    fabricMode: 'regions',
  };
}

function makeEditor(pattern: PatternDocument, cloths: ClothAsset[]) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const editor = new PatternEditor(host, pattern, 'cm', {
    onChange: () => {},
    getFabrics: () => new FabricLibrary(DEFAULT_FABRIC_LIBRARY),
    getCloths: () => cloths,
  });
  return { host, editor };
}

describe('PatternEditor cloth fragments', () => {
  it('adds multiple project cloth fragments from the regions-mode menu', () => {
    const cloth = createClothAsset('Scrap', {
      id: 'cloth_1',
      fabricId: 'silk-ivory',
      shape: createRectClothShape(50, 40),
    });
    const pattern = squarePiece();
    const { host, editor } = makeEditor(pattern, [cloth]);
    editor.setTool('fabric');
    (host.querySelector('button[data-fabric-mode="regions"]') as HTMLButtonElement).click();

    const addOne = () => {
      (host.querySelector('button[data-fabric-add-cloth]') as HTMLButtonElement).click();
      (host.querySelector('button[data-cloth-menu-cloth="cloth_1"]') as HTMLButtonElement).click();
    };
    addOne();
    addOne();

    expect(pattern.clothFragments).toHaveLength(2);
    expect(pattern.clothFragments!.every((fragment) => fragment.clothId === 'cloth_1')).toBe(true);
    expect(pattern.clothFragments![0]!.widthCm).toBe(50);
    expect(pattern.clothFragments![1]!.id).not.toBe(pattern.clothFragments![0]!.id);
    // The piece sits under the first fragment and takes the cloth.
    expect(pattern.pieces[0]!.fabricId).toBe('silk-ivory');
    expect(pattern.pieces[0]!.clothId).toBe('cloth_1');

    const deleteButton = host.querySelector(
      'button[data-cloth-fragment-delete]'
    ) as HTMLButtonElement;
    expect(deleteButton).toBeTruthy();
    deleteButton.click();
    expect(pattern.clothFragments).toHaveLength(1);

    host.remove();
  });

  it('shows a manage option even when the project has no cloth', () => {
    const pattern = squarePiece();
    const { host, editor } = makeEditor(pattern, []);
    editor.setTool('fabric');
    (host.querySelector('button[data-fabric-mode="regions"]') as HTMLButtonElement).click();
    (host.querySelector('button[data-fabric-add-cloth]') as HTMLButtonElement).click();
    expect(host.textContent).toContain('No cloth in this project');
    host.remove();
  });
});
