/**
 * The fabric library's example mesh: a rectangle of cloth draped over a sphere.
 *
 * Generated procedurally so the drape can be tuned without shipping a heavy
 * asset: the sheet follows the sphere over the cap, gathers into radial folds
 * as it leaves the crown, and hangs in a square-ish skirt with lower corners.
 * The result is uploaded as a static renderable so the preview can show how a
 * variant catches the light without running a live simulation.
 */
import { mat4 } from 'gl-matrix';

export type DrapedClothMesh = {
  /** Interleaved xyz, world units. */
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  /** Triangle indices into the positions. */
  indices: Uint32Array<ArrayBuffer>;
  /** One uv pair per vertex, for the albedo image. */
  uvs: Float32Array<ArrayBuffer>;
  /** The sphere the cloth lies over. */
  sphereRadius: number;
};

const GRID = 41;
const CLOTH_SIZE = 4.0;
const SPHERE_RADIUS = 1.2;
const FOLD_COUNT = 8;
const FOLD_PHASE = 0.65;
const SKIRT_DROP = 1.42;
const SKIRT_GATHER = 0.44;
const FOLD_AMPLITUDE = 0.34;
const YAW = (10 * Math.PI) / 180;

let cached: DrapedClothMesh | null = null;

/** The example drape, generated on first use and reused after that. */
export function drapedClothMesh(): DrapedClothMesh {
  if (cached) return cached;
  cached = drapeOverSphere();
  return cached;
}

function drapeOverSphere(): DrapedClothMesh {
  const count = GRID * GRID;
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices: number[] = [];
  const cosYaw = Math.cos(YAW);
  const sinYaw = Math.sin(YAW);
  const half = CLOTH_SIZE / 2;

  for (let j = 0; j < GRID; j += 1) {
    for (let i = 0; i < GRID; i += 1) {
      const id = j * GRID + i;
      const u = i / (GRID - 1);
      const v = j / (GRID - 1);
      const flatX = (u - 0.5) * CLOTH_SIZE;
      const flatZ = (v - 0.5) * CLOTH_SIZE;
      const radius = Math.hypot(flatX, flatZ);
      const angle = Math.atan2(flatZ, flatX);
      const ripple = Math.sin(angle * FOLD_COUNT + FOLD_PHASE);

      let x = flatX;
      let z = flatZ;
      let y: number;
      if (radius <= SPHERE_RADIUS) {
        y = Math.sqrt(Math.max(0, SPHERE_RADIUS * SPHERE_RADIUS - radius * radius));
        y += 0.012 * ripple * Math.pow(radius / SPHERE_RADIUS, 4);
      } else {
        const over = radius - SPHERE_RADIUS;
        const gather = Math.min(FOLD_AMPLITUDE, over * 0.55);
        const skirtRadius = SPHERE_RADIUS + over * SKIRT_GATHER + ripple * gather * 0.55;
        x = Math.cos(angle) * skirtRadius;
        z = Math.sin(angle) * skirtRadius;
        y = -over * SKIRT_DROP + ripple * gather;
      }

      const xr = cosYaw * x - sinYaw * z;
      const zr = sinYaw * x + cosYaw * z;
      const k = id * 3;
      positions[k] = xr;
      positions[k + 1] = y;
      positions[k + 2] = zr;
      uvs[id * 2] = u;
      uvs[id * 2 + 1] = v;

      if (i + 1 >= GRID || j + 1 >= GRID) continue;
      const a = id;
      const b = id + 1;
      const c = id + GRID;
      const d = id + GRID + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  return {
    positions,
    normals: computeNormals(positions, indices),
    indices: new Uint32Array(indices),
    uvs,
    sphereRadius: SPHERE_RADIUS,
  };
}

function computeNormals(
  positions: Float32Array<ArrayBuffer>,
  indices: readonly number[]
): Float32Array<ArrayBuffer> {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3;
    const b = indices[t + 1]! * 3;
    const c = indices[t + 2]! * 3;
    const ux = positions[b]! - positions[a]!;
    const uy = positions[b + 1]! - positions[a + 1]!;
    const uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!;
    const vy = positions[c + 1]! - positions[a + 1]!;
    const vz = positions[c + 2]! - positions[a + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      normals[k] += nx;
      normals[k + 1] += ny;
      normals[k + 2] += nz;
    }
  }
  for (let k = 0; k < normals.length; k += 3) {
    const length = Math.hypot(normals[k]!, normals[k + 1]!, normals[k + 2]!) || 1;
    normals[k] /= length;
    normals[k + 1] /= length;
    normals[k + 2] /= length;
  }
  return normals;
}

/** GPU buffers for the generated drape, plus the opacity its fabric asks for. */
export class StaticFabricCloth {
  private readonly device: GPUDevice;
  private readonly positionBuffer: GPUBuffer;
  private readonly normalBuffer: GPUBuffer;
  private readonly indexBuffer: GPUBuffer;
  private readonly colorBuffer: GPUBuffer;
  private readonly uvBuffer: GPUBuffer;
  private readonly alphaBuffer: GPUBuffer;
  private readonly alphaData: Float32Array<ArrayBuffer>;
  private readonly model = mat4.create();
  private readonly indexCount: number;
  private opacity = 1;

  constructor(
    device: GPUDevice,
    readonly mesh: DrapedClothMesh
  ) {
    this.device = device;
    this.positionBuffer = makeBuffer(device, mesh.positions, GPUBufferUsage.VERTEX);
    this.normalBuffer = makeBuffer(device, mesh.normals, GPUBufferUsage.VERTEX);
    this.indexBuffer = makeBuffer(device, mesh.indices, GPUBufferUsage.INDEX);
    this.uvBuffer = makeBuffer(device, mesh.uvs, GPUBufferUsage.VERTEX);
    const colors = new Float32Array(mesh.positions.length).fill(1);
    this.colorBuffer = makeBuffer(device, colors, GPUBufferUsage.VERTEX);
    this.alphaData = new Float32Array(mesh.positions.length / 3).fill(1);
    this.alphaBuffer = makeBuffer(device, this.alphaData, GPUBufferUsage.VERTEX);
    this.indexCount = mesh.indices.length;
  }

  setOpacity(opacity: number): void {
    const next = Math.min(1, Math.max(0.05, opacity));
    if (next === this.opacity) return;
    this.opacity = next;
    this.alphaData.fill(next);
    this.device.queue.writeBuffer(this.alphaBuffer, 0, this.alphaData);
  }

  getModelMatrix(): mat4 {
    return this.model;
  }

  getPositionBuffer(): GPUBuffer {
    return this.positionBuffer;
  }

  getNormalBuffer(): GPUBuffer {
    return this.normalBuffer;
  }

  getIndexBuffer(): GPUBuffer {
    return this.indexBuffer;
  }

  getIndexCount(): number {
    return this.indexCount;
  }

  getIndexFormat(): GPUIndexFormat {
    return 'uint32';
  }

  getGround(): null {
    return null;
  }

  getColorBuffer(): GPUBuffer {
    return this.colorBuffer;
  }

  getUvBuffer(): GPUBuffer {
    return this.uvBuffer;
  }

  getAlphaBuffer(): GPUBuffer {
    return this.alphaBuffer;
  }

  hasTranslucentPieces(): boolean {
    return this.opacity < 0.999;
  }

  isStrainMapEnabled(): boolean {
    return false;
  }

  getWireframeBuffers(): null {
    return null;
  }

  getWireframeEdges(): null {
    return null;
  }

  getFloor(): null {
    return null;
  }

  getSeamLineVertexCount(): number {
    return 0;
  }

  getSeamLinePositionBuffer(): null {
    return null;
  }

  getSeamLineNormalBuffer(): null {
    return null;
  }

  getPositionsSnapshot(): Float32Array<ArrayBuffer> {
    return this.mesh.positions;
  }

  getTriangleIndices(): Uint32Array<ArrayBuffer> {
    return this.mesh.indices;
  }

  destroy(): void {
    this.positionBuffer.destroy();
    this.normalBuffer.destroy();
    this.indexBuffer.destroy();
    this.colorBuffer.destroy();
    this.uvBuffer.destroy();
    this.alphaBuffer.destroy();
  }
}

function makeBuffer(
  device: GPUDevice,
  data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>,
  usage: GPUBufferUsageFlags
): GPUBuffer {
  const buffer = device.createBuffer({
    size: data.byteLength,
    usage: usage | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(buffer, 0, data);
  return buffer;
}
