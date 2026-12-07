import { describe, expect, it } from 'vitest';
import { copyProjectAsNew, createDefaultProject, rectPiece } from './createDefault';
import { isEmbeddedStage, simChainIds } from './nodeDuplicates';

describe('a new project', () => {
  it('starts with one empty 2D pattern container', () => {
    const project = createDefaultProject();
    const frames = project.canvas.nodes.filter((node) => node.type === 'patternFrame');
    expect(frames).toHaveLength(1);
    const pattern = project.patterns.find(
      (entry) => entry.id === (frames[0] as { patternId: string }).patternId
    );
    expect(pattern).toBeTruthy();
    expect(pattern!.pieces).toEqual([]);
    expect(pattern!.seams).toEqual([]);
  });

  it('starts with one 3D container wired to that pattern', () => {
    const project = createDefaultProject();
    const drapes = project.canvas.nodes.filter((node) => node.type === 'simViewport');
    expect(drapes).toHaveLength(1);
    const frame = project.canvas.nodes.find((node) => node.type === 'patternFrame') as
      | { patternId: string }
      | undefined;
    const simId = (drapes[0] as { simId: string }).simId;
    const chain = simChainIds(project, simId);
    const mesh = project.meshes.find((entry) => entry.id === chain.meshId);
    expect(mesh?.patternId).toBe(frame?.patternId);
    expect(chain.transformId).toBeTruthy();
    // No pieces yet, so there is nothing to mesh until the first panel is drawn.
    expect(mesh?.geometry).toBeNull();
  });

  it('copies the current project into an independent new file', () => {
    const original = createDefaultProject();
    const frame = original.canvas.nodes.find((node) => node.type === 'patternFrame') as {
      patternId: string;
    };
    const pattern = original.patterns.find((entry) => entry.id === frame.patternId)!;
    pattern.pieces.push(rectPiece('Front panel', 40, 50, { x: 5, y: 5 }));

    const copy = copyProjectAsNew(original, 'Study copy');
    expect(copy.id).not.toBe(original.id);
    expect(copy.name).toBe('Study copy');
    expect(copy.canvas.nodes.map((node) => node.id)).toEqual(
      original.canvas.nodes.map((node) => node.id)
    );
    // A copy is independent: editing it must not reach back into the original.
    const copiedPattern = copy.patterns.find((entry) => entry.id === frame.patternId)!;
    copiedPattern.pieces[0]!.points[0]!.anchor.x = 999;
    expect(pattern.pieces[0]!.points[0]!.anchor.x).not.toBe(999);
    expect(copiedPattern.pieces[0]!.points[0]!.id).toBe(pattern.pieces[0]!.points[0]!.id);
  });

  it('keeps the remesh and transform stages inside the drape, not on the board', () => {
    const project = createDefaultProject();
    const stages = project.canvas.nodes.filter(
      (node) => node.type === 'meshFrame' || node.type === 'transform3d'
    );
    expect(stages.length).toBeGreaterThan(0);
    expect(stages.every((node) => isEmbeddedStage(project, node))).toBe(true);
    const visible = project.canvas.nodes.filter(
      (node) => node.type === 'patternFrame' || node.type === 'simViewport'
    );
    expect(visible.map((node) => node.type)).toEqual(['patternFrame', 'simViewport']);
  });
});
