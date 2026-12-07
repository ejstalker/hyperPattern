import { describe, expect, it } from 'vitest';
import { drapedClothMesh } from './previewCloth';

describe('the fabric preview drape', () => {
  it('hangs a rectangular cloth over the sphere with folds', () => {
    const mesh = drapedClothMesh();
    const vertices = mesh.positions.length / 3;
    const grid = Math.round(Math.sqrt(vertices));
    expect(grid).toBeGreaterThan(20);
    expect(mesh.indices.length).toBe(((grid - 1) * (grid - 1) * 2) * 3);
    expect(mesh.uvs.length).toBe(vertices * 2);

    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < vertices; i += 1) {
      minY = Math.min(minY, mesh.positions[i * 3 + 1]!);
      maxY = Math.max(maxY, mesh.positions[i * 3 + 1]!);
      minX = Math.min(minX, mesh.positions[i * 3]!);
      maxX = Math.max(maxX, mesh.positions[i * 3]!);
    }
    // It rests on the crown and hangs around the sides rather than staying flat.
    expect(maxY).toBeGreaterThan(1.2);
    expect(minY).toBeLessThan(0);
    expect(maxX - minX).toBeGreaterThan(2.5);

    // Normals are usable for shading.
    for (let i = 0; i < vertices; i += 1) {
      const length = Math.hypot(
        mesh.normals[i * 3]!,
        mesh.normals[i * 3 + 1]!,
        mesh.normals[i * 3 + 2]!
      );
      expect(length).toBeCloseTo(1, 5);
    }
  });
});
