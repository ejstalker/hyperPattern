import type { mat4, vec3 } from 'gl-matrix';
import type { SdfVolume } from '../mesh/sdfVolume';
import type { SimParams, SimPose } from '../project/types';
import type { FabricPhysics } from '../fabrics/library';

export type DrapeEngineKind = 'cpu-mass-spring' | 'gpu-xpbd';

/** Collision body used for avatar / floor render + CPU resolve. */
export interface ClothCollider {
  getFootprintRadius(): number;
  getModelMatrix(): mat4;
  getPositionBuffer(): GPUBuffer;
  getNormalBuffer(): GPUBuffer;
  getIndexBuffer(): GPUBuffer;
  getIndexCount(): number;
  /** Optional SDF volume for GPU XPBD mesh collision (kind 4). */
  getSdfVolume?(): SdfVolume | null;
}

export interface ClothFloor {
  getModelMatrix(): mat4;
  getPositionBuffer(): GPUBuffer;
  getNormalBuffer(): GPUBuffer;
  getIndexBuffer(): GPUBuffer;
  getIndexCount(): number;
  usesRadialGradient?(): boolean;
  getGradientHalfExtent?(): number;
}

export interface ClothRenderExtras {
  getFloor?(): ClothFloor | null;
  getSeamLineVertexCount?(): number;
  getSeamLinePositionBuffer?(): GPUBuffer | null;
  getSeamLineNormalBuffer?(): GPUBuffer | null;
}

export interface ClothSimulator extends ClothRenderExtras {
  destroy(): void;
  update(simulate?: boolean): void;
  applyParams(params: SimParams): void;
  exportPose(): SimPose;
  applyPose(pose: SimPose): void;
  resetToInitialState(): void;
  setAvatar(avatar: ClothCollider): void;
  getGround(): ClothCollider;

  getVertexPieceIds(): readonly string[];
  raycast(
    origin: vec3,
    dir: vec3
  ): { t: number; point: vec3; pieceId: string } | null;
  getCentroid(pieceId?: string): vec3;
  getPieceCentroidTuple(pieceId: string): [number, number, number];
  setPieceCentroid(pieceId: string, target: [number, number, number]): void;
  applyPieceEulerDegrees(pieceId: string, eulerDeg: [number, number, number]): void;
  applyPieceQuat(pieceId: string, quatXyZw: [number, number, number, number]): void;
  translateBy(delta: vec3, pieceId?: string): void;
  rotateBy(axis: vec3, radians: number, pieceId: string): void;
  /**
   * Pin a piece's particles at their current positions (freeze) or release
   * them. Seam constraints stay live either way: a fixed end simply does not
   * move while the other end is still pulled.
   */
  setPieceFrozen(pieceId: string, frozen: boolean): void;
  isPieceFrozen(pieceId: string): boolean;
  getFrozenPieceIds(): string[];
  /**
   * Hold a piece *and* take it out of the simulation: it keeps its pose, but
   * none of its constraints, contact or weight touches the rest of the cloth.
   * Freeze and ghost are alternatives — one replaces the other.
   */
  setPieceGhosted?(pieceId: string, ghosted: boolean): void;
  isPieceGhosted?(pieceId: string): boolean;
  getGhostedPieceIds?(): string[];
  /** Live positions of every ghosted piece, keyed by piece id (flat xyz). */
  captureGhostState?(): Record<string, number[]>;
  /** Re-ghost pieces on a freshly built cloth, at their saved positions. */
  applyGhostState?(state: Record<string, number[]> | null | undefined): void;
  /** Live positions of every frozen piece, keyed by piece id (flat xyz). */
  captureFrozenState(): Record<string, number[]>;
  /**
   * Re-pin frozen pieces on a freshly built cloth, placing each at its saved
   * positions when the particle count still matches (otherwise at rest).
   */
  applyFrozenState(state: Record<string, number[]> | null | undefined): void;
  setDragging(dragging: boolean): void;
  /** Latest particle positions (xyz interleaved, world units) for overlays, or null. */
  getPositionsSnapshot?(): Float32Array | null;
  /** The flat layout the cloth was rebuilt from — its rest shape, for export. */
  getRestPositionsSnapshot?(): Float32Array | null;
  /** Triangle indices into those positions, for exporting the cloth as a mesh. */
  getTriangleIndices?(): Uint32Array | null;

  getModelMatrix(): mat4;
  getPositionBuffer(): GPUBuffer;
  getNormalBuffer(): GPUBuffer;
  getIndexBuffer(): GPUBuffer;
  getIndexFormat(): GPUIndexFormat;
  getIndexCount(): number;
  getWireframeBuffers(): {
    positionBuffer: GPUBuffer;
    normalBuffer: GPUBuffer;
    indexBuffer: GPUBuffer;
    indexFormat: GPUIndexFormat;
    indexCount: number;
  } | null;
  /**
   * Line-list edge indices for the wireframe shading mode, paired with the
   * simulator's own position/normal buffers. Static for the life of the mesh.
   */
  getWireframeEdges?(): {
    indexBuffer: GPUBuffer;
    indexFormat: GPUIndexFormat;
    indexCount: number;
  } | null;

  /** Per-vertex RGB for strain visualization (same count as particles). */
  getColorBuffer?(): GPUBuffer | null;
  /** Per-vertex texture coordinates (two f32 per particle), for the albedo image. */
  getUvBuffer?(): GPUBuffer | null;
  /** Replace the UVs in place — a piece's mapping changed, the cloth did not. */
  setUvs?(uvs: Float32Array | readonly number[]): void;
  /** Re-bake mass and spring stiffness after a piece's fabric changed. */
  applyFabricPhysics?(
    fabricForPiece: (pieceId: string) => FabricPhysics | null
  ): void;
  /** Per-vertex opacity (one f32 per vertex) for frozen, ghosted or sheer pieces. */
  getAlphaBuffer?(): GPUBuffer | null;
  /** Set sheer fabric opacity by piece; missing entries are opaque. */
  setPieceOpacities?(opacities: ReadonlyMap<string, number>): void;
  /** True while some piece is not fully opaque, so the blended pass is needed. */
  hasTranslucentPieces?(): boolean;
  setStrainMapEnabled?(enabled: boolean): void;
  isStrainMapEnabled?(): boolean;
}
