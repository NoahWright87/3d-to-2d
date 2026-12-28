/**
 * What a game wants baked from the soldier kit: plain JSON, so the game can own it. See
 * docs/SOLDIER-KIT.md. Everything the kit can't do is refused by name, before anything renders.
 */
import { SOLDIER_ACTIONS, actionSeconds, type SoldierActionId } from './actions';
import { SOLDIER_CLIP_IDS, type SoldierClipId } from './clips';
import { FALL_IDS, type FallId } from './deaths';
import { ARMOR_IDS, GUN_IDS, WORN_IDS, type ArmorId, type GunId, type WornId } from './gear-ids';
import {
  DROP_SECONDS,
  KNEEL_SECONDS,
  SOLDIER_LAYERS,
  SOLDIER_POSE_IDS,
  SPRITE_PX_PER_METER,
  type SoldierLayer,
  type SoldierPoseId,
} from './poses';
import {
  VEHICLE_BODIES,
  VEHICLE_IDS,
  VEHICLE_LOOKS,
  VEHICLE_WEAPONS,
  type BodyId,
  type VehicleId,
  type VehicleWeaponId,
} from './vehicles';

const ACTION_IDS = Object.keys(SOLDIER_ACTIONS) as SoldierActionId[];

export interface MoveSpec {
  /** An animation; without one he holds `pose` (standing unless said otherwise). */
  clip?: SoldierClipId;
  pose?: SoldierPoseId;
  /** Something done with the gun on top of it. */
  action?: SoldierActionId;
  loop?: boolean;
  /** Keep the chest where standing has it, so these legs fit under any upper body. */
  pinned?: boolean;
  /** The gun is up: note where its muzzle is in each frame. */
  aimed?: boolean;
  /** Only how the clip ends, laid out along +x, with nothing in his hands. */
  lying?: boolean;
}

export type SheetSpec =
  | { kind: 'arms'; armor: ArmorId; gun: GunId; moves: string[] }
  | { kind: 'wear'; armor: ArmorId; layers: Partial<Record<SoldierLayer, string[]>> }
  | { kind: 'worn'; gear: Partial<Record<WornId, string[]>> }
  | { kind: 'falls'; armor: ArmorId; falls: FallId[]; seconds: number; frames: number }
  | { kind: 'pieces'; armor: ArmorId; stump: number }
  | { kind: 'dropped'; guns: GunId[] }
  | {
      kind: 'vehicle';
      vehicle: VehicleId;
      bodies: BodyId[];
      weapons: VehicleWeaponId[];
      rollFrames: number;
      recoilFrames: number;
      /** What the game was built for; the bake fails if the model has moved on. */
      rollMeters?: number;
      mount?: [number, number];
    };

export interface BakeConfig {
  fps: number;
  /** Colors per sheet, clear included. At most 32. */
  colors: number;
  moves: Record<string, MoveSpec>;
  /** By sheet name, which is also the file name. */
  sheets: Record<string, SheetSpec>;
  /** Numbers the game has built in. The bake fails if the kit's are different. */
  expect?: {
    pxPerMeter?: number;
    dropSeconds?: number;
    kneelSeconds?: number;
    actions?: Partial<Record<SoldierActionId, number>>;
  };
}

/** Everything wrong with a config, in words; empty if it can be baked. */
export function problems(config: BakeConfig): string[] {
  const out: string[] = [];
  const known = (where: string, what: string, ids: readonly string[], id: unknown): void => {
    if (!ids.includes(id as string))
      out.push(`${where}: unknown ${what} "${String(id)}" (known: ${ids.join(', ')})`);
  };
  const same = (what: string, wanted: unknown, is: unknown): void => {
    if (wanted !== undefined && JSON.stringify(wanted) !== JSON.stringify(is))
      out.push(
        `expected ${what} to be ${JSON.stringify(wanted)}, but the kit has ${JSON.stringify(is)}`,
      );
  };
  if (!(config.fps > 0)) out.push('fps must be a number above 0');
  if (!(config.colors >= 2 && config.colors <= 32)) out.push('colors must be from 2 to 32');
  const moves = config.moves ?? {};
  for (const [id, move] of Object.entries(moves)) {
    if (move.clip) known(`move ${id}`, 'clip', SOLDIER_CLIP_IDS, move.clip);
    if (move.pose) known(`move ${id}`, 'pose', SOLDIER_POSE_IDS, move.pose);
    if (move.action) known(`move ${id}`, 'action', ACTION_IDS, move.action);
    if (move.lying && !move.clip) out.push(`move ${id}: "lying" needs a clip`);
  }
  for (const [id, sheet] of Object.entries(config.sheets ?? {})) {
    const at = `sheet ${id}`;
    if (!/^[\w-]+$/.test(id)) out.push(`${at}: use only letters, digits, _ and - in its name`);
    const list = (ids: string[] | undefined): void =>
      ids?.forEach((m) => known(at, 'move', Object.keys(moves), m));
    if ('armor' in sheet) known(at, 'armor', ARMOR_IDS, sheet.armor);
    switch (sheet.kind) {
      case 'arms':
        known(at, 'gun', GUN_IDS, sheet.gun);
        list(sheet.moves);
        break;
      case 'wear':
        for (const [layer, ids] of Object.entries(sheet.layers)) {
          known(at, 'layer', SOLDIER_LAYERS, layer);
          list(ids);
        }
        break;
      case 'worn':
        for (const [gear, ids] of Object.entries(sheet.gear)) {
          known(at, 'gear', WORN_IDS, gear);
          list(ids);
        }
        break;
      case 'falls':
        for (const fall of sheet.falls) known(at, 'fall', FALL_IDS, fall);
        break;
      case 'dropped':
        for (const gun of sheet.guns) known(at, 'gun', GUN_IDS, gun);
        break;
      case 'vehicle':
        known(at, 'vehicle', VEHICLE_IDS, sheet.vehicle);
        for (const b of sheet.bodies) known(at, 'body', VEHICLE_BODIES, b);
        for (const w of sheet.weapons) known(at, 'weapon', VEHICLE_WEAPONS, w);
        same(`${id}.rollMeters`, sheet.rollMeters, VEHICLE_LOOKS[sheet.vehicle]?.rollMeters);
        same(`${id}.mount`, sheet.mount, VEHICLE_LOOKS[sheet.vehicle]?.mount);
        break;
      case 'pieces':
        break;
      default:
        out.push(`${at}: unknown kind "${String((sheet as { kind: unknown }).kind)}"`);
    }
  }
  if (!Object.keys(config.sheets ?? {}).length) out.push('no sheets to bake');
  const { expect } = config;
  same('pxPerMeter', expect?.pxPerMeter, SPRITE_PX_PER_METER);
  same('dropSeconds', expect?.dropSeconds, DROP_SECONDS);
  same('kneelSeconds', expect?.kneelSeconds, KNEEL_SECONDS);
  for (const [id, seconds] of Object.entries(expect?.actions ?? {}))
    same(
      `the length of ${id}`,
      seconds,
      ACTION_IDS.includes(id as SoldierActionId) ? actionSeconds(id as SoldierActionId) : null,
    );
  return out;
}

/** Frame counts that still come out even when a game shows every 2nd or 3rd. */
export function moveFrames(
  move: MoveSpec,
  fps: number,
  clipSeconds: (id: SoldierClipId) => number,
): number {
  if (move.lying || (!move.action && !move.clip)) return 1;
  const seconds = move.action ? actionSeconds(move.action) : clipSeconds(move.clip!);
  return Math.max(6, Math.round((seconds * fps) / 6) * 6) + (move.loop ? 0 : 1);
}
