/**
 * The live material preview inside the fabric library.
 *
 * A generated rectangle of cloth draped over a sphere is uploaded once and lit
 * with the variant being edited. The shared studio environment supplies the HDRI,
 * so the preview and the drape viewports agree about the light.
 */
import { Camera } from '../Camera';
import { Renderer } from '../Renderer';
import { buildObj, downloadTextFile, objFileName } from '../export/objExport';
import { Environment, listHdris } from '../render/environment';
import { MaterialLibrary } from '../render/materials';
import { createViewportRenderer } from '../sim/SimViewportRuntime';
import { materialForVariant, type FabricVariant } from './library';
import { drapedClothMesh, StaticFabricCloth } from './previewCloth';

export type FabricPreviewHandle = {
  /** Follow the variant being edited: colour, PBR, texture, sheer opacity. */
  setVariant(variant: FabricVariant): void;
  /** The HDRI files the dev server publishes. */
  hdris(): Promise<string[]>;
  /** The HDRI the shared environment is showing now. */
  currentHdri(): string | null;
  setHdri(file: string | null): Promise<void>;
  /** Download the draped example as a static OBJ. */
  saveMesh(): void;
  destroy(): void;
};

export class FabricPreview implements FabricPreviewHandle {
  private readonly canvas: HTMLCanvasElement;
  private readonly device: GPUDevice;
  private readonly environment: Environment;
  private readonly camera = new Camera();
  private renderer: Renderer | null = null;
  private cloth: StaticFabricCloth | null = null;
  private frame = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private dragPointer: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;

  constructor(canvas: HTMLCanvasElement, device: GPUDevice, environment: Environment) {
    this.canvas = canvas;
    this.device = device;
    this.environment = environment;
  }

  static async create(
    canvas: HTMLCanvasElement,
    device: GPUDevice,
    environment: Environment,
    variant: FabricVariant
  ): Promise<FabricPreview> {
    const preview = new FabricPreview(canvas, device, environment);
    await preview.init(variant);
    return preview;
  }

  private async init(variant: FabricVariant): Promise<void> {
    this.resize();
    const { renderer } = await createViewportRenderer(this.device, this.canvas);
    if (this.disposed) return;
    this.renderer = renderer;
    renderer.attachEnvironment(this.environment);
    renderer.setShadingMode('pbr');
    renderer.attachMaterials(this.materialsFor(variant));
    this.cloth = new StaticFabricCloth(this.device, drapedClothMesh());
    this.cloth.setOpacity(variant.sheer ? variant.opacity ?? 0.45 : 1);
    this.camera.setDistance(7.6);
    this.camera.setIncline(27);
    this.camera.setAzimuth(28);
    this.camera.setPanY(-0.35);
    this.bindOrbitControls();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
        this.draw();
      });
      this.resizeObserver.observe(this.canvas);
    }
    this.loop();
  }

  private materialsFor(variant: FabricVariant): MaterialLibrary {
    return new MaterialLibrary({
      cloth: materialForVariant(variant),
      // A neutral model keeps the fabric's own colour and metalness readable.
      reference: { color: [0.34, 0.34, 0.36], roughness: 0.82, metallic: 0 },
      pedestal: { color: [0.22, 0.22, 0.23], roughness: 0.9, metallic: 0 },
    });
  }

  setVariant(variant: FabricVariant): void {
    if (this.disposed || !this.renderer || !this.cloth) return;
    this.renderer.attachMaterials(this.materialsFor(variant));
    this.cloth.setOpacity(variant.sheer ? variant.opacity ?? 0.45 : 1);
    this.draw();
  }

  async hdris(): Promise<string[]> {
    return listHdris();
  }

  currentHdri(): string | null {
    return this.environment.currentSettings.hdri;
  }

  async setHdri(file: string | null): Promise<void> {
    await this.environment.setHdri(file);
    this.draw();
  }

  saveMesh(): void {
    const mesh = this.cloth?.mesh;
    if (!mesh) return;
    const text = buildObj([
      { name: 'Fabric drape', positions: mesh.positions, indices: mesh.indices },
    ]);
    downloadTextFile(text, objFileName('fabric-drape'), 'model/obj');
  }

  destroy(): void {
    this.disposed = true;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.unbindOrbitControls();
    this.cloth?.destroy();
    this.cloth = null;
    this.renderer = null;
  }


  /** Orbit and wheel-zoom, matching the drape viewports' left-drag camera. */
  private bindOrbitControls(): void {
    this.canvas.style.cursor = 'grab';
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private unbindOrbitControls(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.dragPointer = event.pointerId;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.canvas.style.cursor = 'grabbing';
    this.canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (this.dragPointer === null || event.pointerId !== this.dragPointer) return;
    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.camera.setAzimuth(this.camera.getAzimuth() + dx * 0.4);
    this.camera.setIncline(this.camera.getIncline() + dy * 0.3);
    this.draw();
    event.preventDefault();
    event.stopPropagation();
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (this.dragPointer === null) return;
    this.dragPointer = null;
    this.canvas.style.cursor = 'grab';
    try {
      this.canvas.releasePointerCapture(event.pointerId);
    } catch {
      /* capture may already be gone */
    }
    event.stopPropagation();
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    const factor = event.deltaY > 0 ? 1.06 : 0.94;
    this.camera.setDistance(
      Math.max(2.8, Math.min(14, this.camera.getDistance() * factor))
    );
    this.draw();
  };

  private loop = (): void => {
    if (this.disposed) return;
    this.draw();
    this.frame = requestAnimationFrame(this.loop);
  };

  private draw(): void {
    if (!this.renderer || !this.cloth) return;
    this.camera.update();
    this.renderer.render(this.cloth, this.camera);
  }

  private resize(): void {
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.renderer?.resize(width, height);
    this.camera.setAspect(width / height);
  }
}
