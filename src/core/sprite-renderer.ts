/**
 * Renders 3D things to small inked sprites: big and without smoothing, then outlined and shrunk.
 * Every sprite comes with a mask that says which parts can be repainted.
 */
import type { Vector3 } from 'three';
import {
  AmbientLight,
  Color,
  DirectionalLight,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';
import { flattenMask, inkCreases, inkOutline, shrink, type Pixels } from './ink';
import { PAINT_WHITE, type PaintSlot } from './paint';
import type { Camera } from './view';

/** Render this many times larger, then shrink: smooth edges and even ink. */
const OVERSAMPLE = 4;

/** Paint is either fixed, or a color slot at some brightness (1 is the color as picked). */
export type Paint = { color: number } | { slot: PaintSlot; light: number };

export interface SpriteLayer {
  /** Finished, except that anything paintable is bare grey. */
  bare: ImageData;
  /** Which color goes where: red primary, green secondary, blue tertiary. */
  mask: ImageData;
}

export interface Shot {
  /** Sprite size in px. */
  width: number;
  height: number;
  pxPerMeter: number;
  camera: Camera;
  /** The point that lands on the sprite's center, on the camera's near side of everything. */
  eye: Vector3;
  /** How far the camera sees from `eye`, in metres. */
  depth: number;
  /** Line widths in sprite px; 0 for none. */
  outline: number;
  crease: number;
  /** A jump in depth this big, in metres, earns a line. */
  creaseMeters: number;
  /** Where the light comes from, from the model. Default: the camera. */
  light?: Vector3;
  /** Show the backs of surfaces too, where the material says so. For models we didn't make. */
  backs?: boolean;
}

export interface Drawn {
  object: Object3D;
  /** Not drawn itself, but covers what is behind it. */
  hides?: boolean;
}

const pair = <T>(make: () => T & { side: unknown }): readonly [front: T, both: T] => [
  make(),
  Object.assign(make(), { side: DoubleSide }),
];

export class SpriteRenderer {
  private readonly gl = new WebGLRenderer({
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly sun = new DirectionalLight(0xffffff, 2.5);
  private readonly copy = document.createElement('canvas').getContext('2d', {
    willReadFrequently: true,
  })!;
  private readonly depth = pair(() => new MeshDepthMaterial());
  private readonly holdOut = new MeshBasicMaterial({ colorWrite: false });
  private readonly masks = {
    primary: pair(() => new MeshBasicMaterial({ color: new Color(1, 0, 0) })),
    secondary: pair(() => new MeshBasicMaterial({ color: new Color(0, 1, 0) })),
    tertiary: pair(() => new MeshBasicMaterial({ color: new Color(0, 0, 1) })),
    none: pair(() => new MeshBasicMaterial({ color: new Color(0, 0, 0) })),
  };
  /** Bare grey for each brightness of paintable part, for the colors to go on. */
  private readonly primer = new Map<number, readonly [MeshLambertMaterial, MeshLambertMaterial]>();

  constructor() {
    this.gl.setPixelRatio(1);
    this.gl.setClearColor(0, 0);
    this.scene.add(this.sun, this.sun.target, new AmbientLight(0xffffff, 0.64));
  }

  /** Draw `objects`, which are all inside `root`. The root is borrowed and put back. */
  shoot(shot: Shot, root: Object3D, objects: readonly Drawn[]): SpriteLayer {
    const home = root.parent;
    this.scene.add(root);
    const [width, height] = [shot.width * OVERSAMPLE, shot.height * OVERSAMPLE];
    this.gl.setSize(width, height, false);
    this.copy.canvas.width = width;
    this.copy.canvas.height = height;
    const [x, y] = [shot.width / 2 / shot.pxPerMeter, shot.height / 2 / shot.pxPerMeter];
    Object.assign(this.camera, { left: -x, right: x, top: y, bottom: -y, far: shot.depth });
    this.camera.position.copy(shot.eye);
    this.camera.up.copy(shot.camera.up);
    this.camera.lookAt(shot.eye.clone().addScaledVector(shot.camera.toCamera, -10));
    this.camera.updateProjectionMatrix();
    this.sun.position.copy(shot.light ?? shot.camera.toCamera);

    const side = (own: Material): 0 | 1 => (shot.backs && own.side === DoubleSide ? 1 : 0);
    try {
      const color = this.pass(objects, (paint, own) => this.primed(paint, own, side(own)));
      const depth = shot.crease ? this.pass(objects, (_, own) => this.depth[side(own)]) : null;
      const mask = this.pass(
        objects,
        (paint, own) => this.masks[paint && 'slot' in paint ? paint.slot : 'none'][side(own)],
      );
      if (depth) {
        const step = (shot.creaseMeters / shot.depth) * 255;
        inkCreases(color, depth, shot.crease * OVERSAMPLE, step);
      }
      if (shot.outline) inkOutline(color, shot.outline * OVERSAMPLE);
      const smallMask = shrink(mask, OVERSAMPLE);
      flattenMask(smallMask);
      return { bare: toImage(shrink(color, OVERSAMPLE)), mask: toImage(smallMask) };
    } finally {
      if (home) home.add(root);
      else root.removeFromParent();
    }
  }

  private primed(paint: Paint | null, own: Material, side: 0 | 1): Material {
    if (!paint || !('slot' in paint)) return own;
    let material = this.primer.get(paint.light);
    if (!material) {
      const grey = (PAINT_WHITE * paint.light) / 255;
      material = pair(() => new MeshLambertMaterial());
      for (const m of material) m.color.setRGB(grey, grey, grey, SRGBColorSpace);
      this.primer.set(paint.light, material);
    }
    return material[side];
  }

  private pass(
    objects: readonly Drawn[],
    pick: (paint: Paint | null, own: Material) => Material,
  ): Pixels {
    const swapped: [Mesh, Material | Material[]][] = [];
    for (const { object, hides } of objects)
      object.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const own = o.material as Material | Material[];
        swapped.push([o, own]);
        const swap = (m: Material): Material =>
          hides
            ? this.holdOut
            : pick((o.userData.paint ?? m.userData.paint ?? null) as Paint | null, m);
        o.material = Array.isArray(own) ? own.map(swap) : swap(own);
        o.renderOrder = hides ? -1 : 0; // it must be in the depth buffer first
      });
    this.gl.render(this.scene, this.camera);
    for (const [mesh, own] of swapped) mesh.material = own;
    const { width, height } = this.copy.canvas;
    this.copy.clearRect(0, 0, width, height);
    this.copy.drawImage(this.gl.domElement, 0, 0);
    return this.copy.getImageData(0, 0, width, height);
  }
}

function toImage(p: Pixels): ImageData {
  const image = new ImageData(p.width, p.height);
  image.data.set(p.data);
  return image;
}
