/** Where each frame goes on a sheet, and the JSON that tells a game how to read it. Pure. */
import type { Direction } from '../core/view';

/** No side longer than this if it can be helped: what every graphics card takes. */
const COMFORTABLE = 4096;
/** Browsers can't make bigger canvases. */
const LARGEST = 16_384;

export interface SheetInfo {
  name: string;
  frameWidth: number;
  frameHeight: number;
  /** Per direction. */
  frames: number;
  columns: number;
  rows: number;
  fps: number;
  loop: boolean;
  /** Frame `i` of a direction is number `start + i` on the sheet, counted along the rows. */
  directions: (Direction & { start: number })[];
  /** The px in each frame where the model's origin (between its feet) is. */
  anchor: { x: number; y: number };
  pxPerMeter: number;
  /** Degrees above the horizon. */
  pitch: number;
}

export function layOut(
  from: Omit<SheetInfo, 'columns' | 'rows' | 'directions'> & {
    facing: readonly Direction[];
    columns: number | null;
  },
): SheetInfo {
  const { facing, columns: wanted, ...rest } = from;
  const { frames, frameWidth, frameHeight } = rest;
  const most = facing.length > 1 ? Math.floor(COMFORTABLE / frameWidth) : 8;
  const columns = Math.min(frames, wanted ?? Math.max(1, most));
  // Every direction starts a row, so a row is easy to find by eye.
  const rowsEach = Math.ceil(frames / columns);
  const rows = rowsEach * facing.length;
  if (columns * frameWidth > LARGEST || rows * frameHeight > LARGEST)
    throw new Error(
      `The sheet would be ${columns * frameWidth} × ${rows * frameHeight} px. Use fewer directions, frames per second or pixels per metre.`,
    );
  const directions = facing.map((d, i) => ({ ...d, start: i * rowsEach * columns }));
  return { ...rest, columns, rows, directions };
}

/** Top left corner of a frame. */
export function corner(info: SheetInfo, direction: number, frame: number): [number, number] {
  const n = info.directions[direction]!.start + frame;
  return [(n % info.columns) * info.frameWidth, Math.floor(n / info.columns) * info.frameHeight];
}
