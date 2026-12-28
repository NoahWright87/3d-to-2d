/** Renders the posed soldier from straight above into transparent sprite layers. */
import { Vector3, type Object3D } from 'three';
import { SpriteRenderer, type SpriteLayer } from '../core/sprite-renderer';
import type { cameraAt } from '../core/view';
import { SPRITE_PX_PER_METER, type SoldierLayer, type SoldierPose } from './poses';
import type { RigPart, SoldierRig } from './rig';

const LINES = { outline: 1.75, crease: 0.9, creaseMeters: 0.06 }; // TUNE
const DEPTH_METERS = 2.4;
const ABOVE = {
  right: new Vector3(1, 0, 0),
  up: new Vector3(0, 0, -1),
  toCamera: new Vector3(0, 1, 0),
} satisfies ReturnType<typeof cameraAt>;

const LAYER_PARTS: Record<SoldierLayer, readonly RigPart[]> = {
  body: ['body'],
  vest: ['vest'],
  weapon: ['arms', 'gun'],
  helmet: ['helmet'],
};
const PARTS: readonly RigPart[] = ['body', 'arms', 'vest', 'worn', 'gun', 'helmet'];

/** What part of the ground a sprite shows. */
export type SpriteFrame = Pick<SoldierPose, 'canvas' | 'pivot'> & {
  /** Height of the lowest thing to draw, if it is below the ground. */
  low?: number;
};

export type { SpriteLayer };

export class SoldierSpriteRenderer {
  private readonly renderer = new SpriteRenderer();

  constructor(private readonly rig: SoldierRig) {}

  /**
   * One layer on its own. The body hides what is behind it, because every combination has one;
   * other kit is left out so any piece can be swapped without re-rendering the rest. The arms are
   * in the weapon layer, and stay when the soldier is not `armed`.
   */
  layer(frame: SpriteFrame, layer: SoldierLayer, armed = true): SpriteLayer {
    return this.render(frame, partsOf(layer, armed), layer === 'body' ? [] : ['body']);
  }

  /** Whatever gear the rig has on (`setWorn`), alone. */
  worn(frame: SpriteFrame): SpriteLayer {
    return this.render(frame, ['worn'], ['body']);
  }

  /** The soldier drawn in one go, wearing `layers`. */
  whole(frame: SpriteFrame, layers: readonly SoldierLayer[], armed = true): SpriteLayer {
    return this.render(
      frame,
      layers.flatMap((l) => partsOf(l, armed)),
      [],
    );
  }

  /** Anything else, all of it. */
  thing(frame: SpriteFrame, root: Object3D): SpriteLayer {
    return this.renderer.shoot(shotOf(frame), root, [{ object: root }]);
  }

  private render(
    frame: SpriteFrame,
    drawn: readonly RigPart[],
    hiding: readonly RigPart[],
  ): SpriteLayer {
    const { rig } = this;
    const visible = PARTS.map((part) => rig.parts[part].map((o) => o.visible));
    for (const part of PARTS) rig.show(part, drawn.includes(part) || hiding.includes(part));
    const objects = PARTS.flatMap((part) =>
      rig.parts[part].map((object) => ({ object, hides: hiding.includes(part) })),
    );
    try {
      return this.renderer.shoot(shotOf(frame), rig.root, objects);
    } finally {
      PARTS.forEach((part, i) => rig.parts[part].forEach((o, j) => (o.visible = visible[i]![j]!)));
    }
  }
}

function shotOf({ canvas, pivot, low }: SpriteFrame) {
  return {
    width: canvas,
    height: canvas,
    pxPerMeter: SPRITE_PX_PER_METER,
    camera: ABOVE,
    eye: new Vector3(pivot[0], DEPTH_METERS - 0.1 + (low ?? 0), pivot[1]),
    depth: DEPTH_METERS,
    ...LINES,
  };
}

function partsOf(layer: SoldierLayer, armed: boolean): readonly RigPart[] {
  return LAYER_PARTS[layer].filter((part) => armed || part !== 'gun');
}
