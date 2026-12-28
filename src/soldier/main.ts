/** `soldier.html`: the soldier kit. `window.soldierKit` is for the command line tool. */
import { problems, type BakeConfig } from './bake-config';
import { BLANK, bakeSheet } from './bake';
import { encodeSheet, points } from './encode';
import { INDEX_STEP, type PackSheet } from './pack-format';
import { COLOR_PRESETS, paintSprite } from '../core/paint';
import { SOLDIER_ACTION_IDS } from './actions';
import { SOLDIER_CLIP_IDS } from './clips';
import { LOADOUT_ARMORS } from './gear-ids';
import { SOLDIER_POSE_IDS } from './poses';
import { SoldierRig } from './rig';
import { SoldierLab, soldierLabLoading, type Look, type SheetFacts } from './soldier-lab';

export interface Baked {
  info: PackSheet;
  width: number;
  height: number;
  /** Color numbers, one byte each, as base64. */
  pixels: string;
  /** The sheet in color, for looking at, as a data URL. */
  preview: string;
  /** Frames rendered, before equal ones were joined. */
  rendered: number;
}

/** PNG data URLs by file name. */
type Files = Record<string, string>;

declare global {
  interface Window {
    soldierKit?: {
      ids: { poses: string[]; clips: string[]; actions: string[]; armors: string[] };
      exportAll(): Files;
      exportSheets(look: Partial<Look>): Promise<{ files: Files; info: SheetFacts }>;
      /** What is wrong with a bake config, in words. */
      problems(config: BakeConfig): string[];
      bake(config: BakeConfig, sheet: string): Baked;
      /** Only where its muzzles and joints are, without rendering. */
      points(config: BakeConfig, sheet: string): Pick<PackSheet, 'muzzles' | 'joints'>;
    };
  }
}

const encode = (canvases: Iterable<[string, HTMLCanvasElement]>): Files =>
  Object.fromEntries([...canvases].map(([name, c]) => [name, c.toDataURL('image/png')]));

function base64(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

function inColor(info: PackSheet, width: number, height: number, pixels: Uint8Array): string {
  const image = new ImageData(width, height);
  const mask = new Uint8ClampedArray(image.data.length);
  pixels.forEach((value, i) => {
    const color = info.palette[value / INDEX_STEP]!;
    image.data.set(color.slice(0, 4), i * 4);
    mask.set(color.slice(4), i * 4);
  });
  paintSprite(image.data, mask, COLOR_PRESETS.olive);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

async function start(root: HTMLElement): Promise<void> {
  const loading = soldierLabLoading();
  root.append(loading);
  const rig = await SoldierRig.load().finally(() => loading.remove());
  const lab = new SoldierLab(root, rig);
  window.soldierKit = {
    ids: {
      poses: [...SOLDIER_POSE_IDS],
      clips: [...SOLDIER_CLIP_IDS],
      actions: [...SOLDIER_ACTION_IDS],
      armors: [...LOADOUT_ARMORS],
    },
    problems,
    bake: (config, sheet) => {
      const raw = lab.withRig((r, sprites) => bakeSheet(r, sprites, config, sheet));
      const { info, width, height, pixels } = encodeSheet(raw, config.colors);
      return {
        info,
        width,
        height,
        pixels: base64(pixels),
        preview: inColor(info, width, height, pixels),
        rendered: raw.length,
      };
    },
    points: (config, sheet) => points(lab.withRig((r) => bakeSheet(r, BLANK, config, sheet))),
    exportAll: () =>
      encode(
        SOLDIER_POSE_IDS.flatMap((pose) =>
          LOADOUT_ARMORS.flatMap((armor) => [...lab.exportPose(pose, armor)]),
        ),
      ),
    exportSheets: async (look) => {
      const { sheets, info } = await lab.exportSheets(look);
      return { files: encode(sheets), info };
    },
  };
}

start(document.getElementById('app')!).catch((error: unknown) => {
  document.getElementById('app')!.textContent =
    error instanceof Error ? error.message : String(error);
});
