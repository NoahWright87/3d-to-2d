/**
 * Pictures of things put together from models: a table with chairs, a rack of crates. Sizes are in
 * sprite px, seen from above, front at the bottom edge. Every part is stretched to its rectangle.
 */
import { Box3, Color, Group, Mesh, Vector3, type MeshStandardMaterial } from 'three';
import { SpriteRenderer } from '../core/sprite-renderer';
import { cameraAt } from '../core/view';
import { openFiles, type Source } from '../converter/load';

export interface PropPart {
  /** A model by its path in this tool's library, or a file next to the recipe. */
  model: string;
  /** Its rectangle on the picture, from the top left. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** How tall, and how far off the ground. */
  height: number;
  base?: number;
  /** Quarter turns. */
  turn?: number;
  /** Degrees tipped toward the camera, to show its front. */
  pitch?: number;
  /** `#rrggbb`: multiplies the model's own colors, or replaces them. */
  tint?: string;
  color?: string;
}
export interface Prop {
  w: number;
  h: number;
  parts: PropPart[];
  /** Also make a strip of this many frames of it falling over its front edge. */
  topple?: number;
}
export interface PropRecipes {
  pxPerMeter?: number;
  props: Record<string, Prop>;
}

const LINES = { outline: 1.75, crease: 0.9, creaseMeters: 0.06 };
const DEPTH_METERS = 2.4;
/** Px left on each axis for the outline. */
const INK = 5;
const TOPPLE_PX = 144;

/** PNGs as data URLs, by name. `find` says where a part's model is. */
export async function renderProps(
  recipes: PropRecipes,
  find: (model: string) => Source,
): Promise<Record<string, string>> {
  const perMeter = recipes.pxPerMeter ?? 100;
  const renderer = new SpriteRenderer();
  const out: Record<string, string> = {};
  const shoot = (root: Group, size: number): ImageData =>
    renderer.shoot(
      {
        width: size,
        height: size,
        pxPerMeter: perMeter,
        camera: cameraAt(90),
        eye: new Vector3(0, DEPTH_METERS - 0.1, 0),
        depth: DEPTH_METERS,
        ...LINES,
      },
      root,
      [{ object: root }],
    ).bare;

  for (const [name, { w, h, parts, topple }] of Object.entries(recipes.props)) {
    const root = new Group();
    for (const p of parts) root.add(await place(p, w, h, find));
    root.scale.set((1 - INK / w) / perMeter, 1 / perMeter, (1 - INK / h) / perMeter);
    const side = Math.max(w, h);
    const picture = canvas(w, h);
    picture.putImageData(shoot(root, side), (w - side) / 2, (h - side) / 2);
    out[name] = picture.canvas.toDataURL();
    if (!topple) continue;
    // Around the front edge on the ground; the picture stays centered on where it stood.
    const hinge = new Group();
    hinge.position.z = (h - INK) / 2 / perMeter;
    root.position.z = -hinge.position.z;
    hinge.add(root);
    const strip = canvas(topple * TOPPLE_PX, TOPPLE_PX);
    for (let i = 0; i < topple; i++) {
      hinge.rotation.x = (Math.PI / 2) * (i / (topple - 1)) ** 2;
      strip.putImageData(shoot(hinge, TOPPLE_PX), i * TOPPLE_PX, 0);
    }
    out[`${name}-topple`] = strip.canvas.toDataURL();
  }
  return out;
}

async function place(
  p: PropPart,
  w: number,
  h: number,
  find: (model: string) => Source,
): Promise<Group> {
  const [opened] = await openFiles([find(p.model)], { matte: false });
  const { root, warnings } = opened!;
  if (warnings.length) throw new Error(`${p.model}: ${warnings.join('; ')}`);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of [o.material].flat() as MeshStandardMaterial[]) {
      if (p.color) m.color.set(p.color);
    }
  });
  if (p.tint) {
    const done = new Set<unknown>();
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      for (const m of [o.material].flat() as MeshStandardMaterial[]) {
        if (done.has(m)) continue;
        done.add(m);
        m.color.multiply(new Color(p.tint));
      }
    });
  }
  const holder = new Group();
  holder.add(root);
  root.rotation.y += ((p.turn ?? 0) * Math.PI) / 2;
  root.rotateOnWorldAxis(new Vector3(1, 0, 0), ((p.pitch ?? 0) * Math.PI) / 180);
  const bounds = new Box3().setFromObject(root);
  const size = bounds.getSize(new Vector3());
  root.position.sub(bounds.min);
  holder.scale.set(p.w / size.x, p.height / size.y, p.h / size.z);
  holder.position.set(p.x - w / 2, p.base ?? 0, p.y - h / 2);
  return holder;
}

function canvas(width: number, height: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c.getContext('2d')!;
}
