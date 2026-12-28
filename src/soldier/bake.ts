/** Renders the frames of one sheet of a bake (`bake-config.ts`) from the 3D soldier. */
import { Mesh, type Group, type Material } from 'three';
import { actionSeconds } from './actions';
import { moveFrames, type BakeConfig, type MoveSpec, type SheetSpec } from './bake-config';
import { SHEET_FRAME_SIZES } from './clips';
import {
  FALLS,
  HELMET_PIECE,
  PIECES,
  PIECE_IDS,
  STUMP_PIECE,
  fallSet,
  lyingSet,
  pieceSet,
} from './deaths';
import type { RawFrame } from './encode';
import { ARMOR_HELMET, type ArmorId, type GunId, type WornId } from './gear-ids';
import { SOLDIER_POSES, SPRITE_PX_PER_METER, type SoldierLayer } from './poses';
import { Ragdoll } from './ragdoll';
import type { SoldierRig } from './rig';
import type { SoldierSpriteRenderer } from './sprite-renderer';
import { buildHull, buildMount, buildWreck, mountMuzzle } from './vehicles';

/** What the bake needs of a renderer. */
export type Shooter = Pick<SoldierSpriteRenderer, 'layer' | 'worn' | 'whole' | 'thing'>;

/** Renders one dot, for when only the places in the pictures matter. */
export const BLANK: Shooter = (() => {
  const shoot = (): { bare: ImageData; mask: ImageData } => {
    const dot = new ImageData(3, 3);
    dot.data[4 * 4 + 3] = 255;
    return { bare: dot, mask: new ImageData(3, 3) };
  };
  return { layer: shoot, worn: shoot, whole: shoot, thing: shoot } as unknown as Shooter;
})();

type Spec<K extends SheetSpec['kind']> = Extract<SheetSpec, { kind: K }>;

export function bakeSheet(
  rig: SoldierRig,
  sprites: Shooter,
  config: BakeConfig,
  id: string,
): RawFrame[] {
  const sheet = config.sheets[id];
  if (!sheet) throw new Error(`No sheet "${id}"`);
  const bake = (name: string, move: string, layer: SoldierLayer | 'worn'): RawFrame[] =>
    bakeMove(rig, sprites, `${name}.${move}`, config.moves[move]!, config.fps, layer);
  switch (sheet.kind) {
    case 'arms':
      dress(rig, sheet.armor, sheet.gun);
      return sheet.moves.flatMap((move) => bake('weapon', move, 'weapon'));
    case 'worn':
      dress(rig, 'medium', 'rifle');
      return (Object.entries(sheet.gear) as [WornId, string[]][]).flatMap(([worn, moves]) => {
        rig.setWorn([worn]);
        return moves.flatMap((move) => bake(worn, move, 'worn'));
      });
    case 'vehicle':
      return bakeVehicle(sprites, sheet);
    case 'falls':
      return bakeFalls(rig, sprites, sheet);
    case 'pieces':
      return bakePieces(rig, sprites, sheet);
    case 'dropped':
      return sheet.guns.map((gun) => {
        rig.setGun(gun);
        return shootThing(sprites, gun, rig.loose('gun', gun.startsWith('shield')));
      });
    case 'wear':
      dress(rig, sheet.armor, 'rifle');
      return (Object.entries(sheet.layers) as [SoldierLayer, string[]][]).flatMap(
        ([layer, moves]) => moves.flatMap((move) => bake(layer, move, layer)),
      );
  }
}

const CLOTHES = ['body', 'vest', 'weapon', 'helmet'] as const;

/** Every fall from a ragdoll, and how he lies after it. */
function bakeFalls(
  rig: SoldierRig,
  sprites: Shooter,
  { armor, falls, seconds, frames: count }: Spec<'falls'>,
): RawFrame[] {
  dress(rig, armor, 'rifle');
  return falls.flatMap((id) => {
    const { shoves, stiff } = FALLS[id];
    rig.apply(SOLDIER_POSES.standing);
    const body = new Ragdoll(rig.limp(), shoves, stiff);
    const frames = Array.from({ length: count }, (_, i) => {
      rig.follow(body.run(i ? seconds / (count - 1) : 0));
      return shootSoldier(sprites, fallSet(id));
    });
    rig.layOut();
    const lying = shootSoldier(sprites, lyingSet(id));
    rig.standUpright();
    return [...frames, lying];
  });
}

/** What a blast leaves of him. */
function bakePieces(
  rig: SoldierRig,
  sprites: Shooter,
  { armor, stump: size }: Spec<'pieces'>,
): RawFrame[] {
  dress(rig, armor, 'rifle');
  const px = ([x, y]: [number, number]): [number, number] => [
    x * SPRITE_PX_PER_METER,
    y * SPRITE_PX_PER_METER,
  ];
  const pieces = PIECE_IDS.map((id) => {
    const { thing, joints } = rig.piece(PIECES[id]!);
    const spots = Object.entries(joints).map(([joint, at]) => [joint, px(at)] as const);
    return { ...shootThing(sprites, pieceSet(id), thing), joints: Object.fromEntries(spots) };
  });
  const stump = shootThing(sprites, pieceSet(STUMP_PIECE), rig.stump(size));
  const helmet = shootThing(sprites, pieceSet(HELMET_PIECE), rig.loose('helmet'));
  return [...pieces, helmet, stump];
}

/** All of him at once, in the smallest picture he fits in. */
function shootSoldier(sprites: Shooter, set: string): RawFrame {
  for (const canvas of SHEET_FRAME_SIZES) {
    if (canvas < 192) continue;
    const { bare, mask } = sprites.whole({ canvas, pivot: [0, 0] }, CLOTHES, false);
    const cut = trim(bare, mask);
    if (cut) return { set, ...cut };
  }
  throw new Error(`${set} does not fit any picture`);
}

function shootThing(sprites: Shooter, set: string, thing: Group): RawFrame {
  for (const canvas of SHEET_FRAME_SIZES) {
    const { bare, mask } = sprites.thing({ canvas, pivot: [0, 0] }, thing);
    const cut = trim(bare, mask);
    if (cut) return { set, ...cut };
  }
  throw new Error(`${set} does not fit any picture`);
}

function bakeVehicle(
  sprites: Shooter,
  { vehicle, bodies, weapons, rollFrames, recoilFrames }: Spec<'vehicle'>,
): RawFrame[] {
  const frame = { canvas: 384, pivot: [0, 0] as const };
  const shoot = (set: string, thing: Group): RawFrame => {
    const { bare, mask } = sprites.thing(frame, thing);
    const cut = trim(bare, mask);
    if (!cut) throw new Error(`${set} does not fit the picture`);
    thing.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      (o.material as Material).dispose();
    });
    return { set, ...cut };
  };
  const frames = (count: number, make: (part: number) => RawFrame): RawFrame[] =>
    Array.from({ length: count }, (_, i) => make(i));
  return [
    ...bodies.flatMap((body) => [
      ...frames(rollFrames, (i) =>
        shoot(`hull.${body}`, buildHull({ vehicle, weapon: weapons[0]!, body }, i / rollFrames)),
      ),
      ...weapons.map((weapon) =>
        shoot(`wreck.${body}.${weapon}`, buildWreck({ vehicle, weapon, body })),
      ),
    ]),
    ...weapons.flatMap((weapon) =>
      frames(recoilFrames, (i) => {
        // Back at once, then slowly home; the last picture is the gun at rest.
        const recoil = 1 - i / (recoilFrames - 1);
        const mount = buildMount(vehicle, weapon, recoil);
        const muzzle: [number, number] = [
          mountMuzzle(vehicle, weapon, recoil) * SPRITE_PX_PER_METER,
          0,
        ];
        return { ...shoot(`gun.${weapon}`, mount), muzzle };
      }),
    ),
  ];
}

function dress(rig: SoldierRig, armor: ArmorId, gun: GunId): void {
  rig.setArmor(armor);
  rig.setHelmet(ARMOR_HELMET[armor] ?? 'pot');
  rig.setGun(gun);
}

function bakeMove(
  rig: SoldierRig,
  sprites: Shooter,
  set: string,
  move: MoveSpec,
  fps: number,
  layer: SoldierLayer | 'worn',
): RawFrame[] {
  const { clip, loop, lying } = move;
  const pose = move.pose ?? 'standing';
  const count = moveFrames(move, fps, (id) => rig.clipSeconds(id));
  const long = lying || clip === 'Go_Prone' || clip === 'Crawl' || (!clip && pose === 'prone');
  const smallest = long ? 256 : 128;
  const aimed = layer === 'weapon' && move.aimed;
  return Array.from({ length: count }, (_, i) => {
    const part = i / (loop ? count : Math.max(1, count - 1));
    const action = move.action && { id: move.action, at: part * actionSeconds(move.action) };
    if (lying) {
      rig.applyClip(clip!, Infinity, false);
      rig.layOut();
    } else if (clip) rig.applyClip(clip, part * rig.clipSeconds(clip), true, action, move.pinned);
    else rig.apply(SOLDIER_POSES[pose], action);
    // The smallest picture he fits in; big ones are slow to make.
    for (const canvas of SHEET_FRAME_SIZES) {
      if (canvas < smallest) continue;
      const frame = { canvas, pivot: [0, 0] as const };
      const { bare, mask } =
        layer === 'worn' ? sprites.worn(frame) : sprites.layer(frame, layer, !lying);
      const cut = trim(bare, mask);
      if (!cut) continue;
      rig.standUpright();
      const [ahead, right] = aimed ? rig.muzzle() : [0, 0];
      const muzzle: [number, number] = [ahead * SPRITE_PX_PER_METER, right * SPRITE_PX_PER_METER];
      return { set, ...cut, ...(aimed ? { muzzle } : {}) };
    }
    throw new Error(`${set} does not fit any picture`);
  });
}

/** The part of a picture that has anything in it; null if it may go on past the edge. */
function trim(bare: ImageData, mask: ImageData): Omit<RawFrame, 'set'> | null {
  const size = bare.width;
  let [x0, y0, x1, y1] = [size, size, 0, 0];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (bare.data[(y * size + x) * 4 + 3]! < 16) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    }
  if (x1 <= x0) [x0, y0, x1, y1] = [size / 2, size / 2, size / 2 + 1, size / 2 + 1];
  if (x0 === 0 || y0 === 0 || x1 === size || y1 === size) return null;
  const [w, h] = [x1 - x0, y1 - y0];
  const cut = ({ data }: ImageData): Uint8Array => {
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      out.set(data.subarray(((y0 + y) * size + x0) * 4, ((y0 + y) * size + x1) * 4), y * w * 4);
    return out;
  };
  return { x: x0 - size / 2, y: y0 - size / 2, w, h, bare: cut(bare), mask: cut(mask) };
}
