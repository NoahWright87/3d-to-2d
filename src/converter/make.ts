/** Makes a sheet: the picture, and what is needed to repaint it. */
import { el } from '../core/dom';
import { paintSprite, type PaintColors } from '../core/paint';
import type { Converter, Plan } from './converter';
import type { Settings } from './settings';
import { corner, type SheetInfo } from './sheet';

export interface Sheet {
  info: SheetInfo;
  color: HTMLCanvasElement;
  /** Only if something can be repainted: the same in grey, and where each color goes. */
  bare: HTMLCanvasElement | null;
  mask: HTMLCanvasElement | null;
}

/** Let the browser draw (and take taps) between slow steps. */
const breathe = (): Promise<void> =>
  new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

/** `keepGoing` hears about every frame, and stops it all by saying no. */
export async function makeSheet(
  converter: Converter,
  settings: Partial<Settings>,
  keepGoing: (done: number, of: number) => boolean = () => true,
): Promise<Sheet | null> {
  const plan: Plan = converter.plan(settings);
  const { info } = plan;
  const canvas = (): HTMLCanvasElement => {
    const c = el('canvas');
    c.width = info.columns * info.frameWidth;
    c.height = info.rows * info.frameHeight;
    return c;
  };
  const [color, bare] = [canvas(), canvas()];
  const mask = Object.keys(plan.settings.paint).length ? canvas() : null;
  const total = info.frames * info.directions.length;
  for (let n = 0; n < total; n++) {
    if (!keepGoing(n, total)) return null;
    await breathe();
    const [direction, frame] = [Math.floor(n / info.frames), n % info.frames];
    const sprite = converter.shoot(plan, direction, frame);
    const at = corner(info, direction, frame);
    bare.getContext('2d')!.putImageData(sprite.bare, ...at);
    mask?.getContext('2d')!.putImageData(sprite.mask, ...at);
  }
  const sheet: Sheet = { info, color, bare: mask && bare, mask };
  if (mask) repaint(sheet, plan.settings.colors);
  else sheet.color = bare;
  return sheet;
}

/** Put other colors on a finished sheet. */
export function repaint({ info, color, bare, mask }: Sheet, colors: PaintColors): void {
  if (!bare || !mask) return;
  const [from, through] = [bare.getContext('2d')!, mask.getContext('2d')!];
  // A row at a time, to go easy on a phone's memory.
  for (let y = 0; y < color.height; y += info.frameHeight) {
    const area = [0, y, color.width, info.frameHeight] as const;
    const pixels = from.getImageData(...area);
    paintSprite(pixels.data, through.getImageData(...area).data, colors);
    color.getContext('2d')!.putImageData(pixels, 0, y);
  }
}

/** The files to save, by name. */
export function filesOf({ info, color, bare, mask }: Sheet): Record<string, HTMLCanvasElement> {
  return {
    [`${info.name}.png`]: color,
    ...(bare && mask ? { [`${info.name}_bare.png`]: bare, [`${info.name}_mask.png`]: mask } : {}),
  };
}
