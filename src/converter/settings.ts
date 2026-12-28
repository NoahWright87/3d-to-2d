/** Everything that decides what a sheet looks like. Plain JSON: the page, the CLI and scripts share it. */
import { PAINT_SLOTS, type PaintColors, type PaintSlot, COLOR_PRESETS } from '../core/paint';
import { DIRECTION_COUNTS, FORWARDS, VIEWS, type Forward, type ViewId } from '../core/view';

export interface Settings {
  /** An animation by name; null for the model as it stands in its file. */
  clip: string | null;
  /** Degrees above the horizon: 90 is straight down, 0 from the side. */
  pitch: number;
  /** Ways the model faces, evenly spread, the first one `startAngle` degrees clockwise from right. */
  directions: number;
  startAngle: number;
  /** Which way the file's own front points. */
  forward: Forward;
  fps: number;
  pxPerMeter: number;
  /** Metres tall, whatever the file says; null: as in the file. */
  height: number | null;
  /** What sits on the anchor: the file's own origin, or the middle of the model's base. */
  origin: 'auto' | 'file' | 'center';
  /** Stay on the spot when the animation walks off. */
  inPlace: boolean;
  /** Leave out the last frame, which is the first again; null: look at the animation. */
  loop: boolean | null;
  /** Square frames of this many px; null: as small as fits. */
  frame: number | null;
  /** Frames per row; null: chosen to suit. */
  columns: number | null;
  /** Line widths in px. */
  outline: number;
  crease: number;
  light: 'camera' | 'sun';
  /** Materials that can be repainted, by name. */
  paint: Record<string, PaintSlot>;
  colors: PaintColors;
}

export const DEFAULTS: Settings = {
  clip: null,
  pitch: 90,
  directions: 1,
  startAngle: 0,
  forward: '+z',
  fps: 12,
  pxPerMeter: 100,
  height: null,
  origin: 'auto',
  inPlace: true,
  loop: null,
  frame: null,
  columns: null,
  outline: 1.75,
  crease: 0.9,
  light: 'camera',
  paint: {},
  colors: { ...COLOR_PRESETS.olive },
};

export const viewSettings = (id: ViewId): Pick<Settings, 'pitch' | 'startAngle'> => ({
  pitch: VIEWS[id].pitch,
  startAngle: VIEWS[id].startAngle,
});

/** Fill in what is left out, and refuse what makes no sense. */
export function complete(given: Partial<Settings>): Settings {
  const s: Settings = { ...DEFAULTS, ...given };
  const within = (
    key: 'pitch' | 'fps' | 'pxPerMeter' | 'outline' | 'crease',
    lo: number,
    hi: number,
  ) => {
    if (!(s[key] >= lo && s[key] <= hi)) throw new Error(`${key} must be from ${lo} to ${hi}`);
  };
  within('pitch', 0, 90);
  within('fps', 1, 60);
  within('pxPerMeter', 1, 2000);
  within('outline', 0, 8);
  within('crease', 0, 8);
  const whole = (key: 'frame' | 'columns', lo: number, hi: number) => {
    const v = s[key];
    if (v !== null && !(Number.isInteger(v) && v >= lo && v <= hi))
      throw new Error(`${key} must be a whole number from ${lo} to ${hi}`);
  };
  whole('frame', 8, 2048);
  whole('columns', 1, 512);
  if (s.height !== null && !(s.height > 0)) throw new Error('height must be above 0');
  if (!(DIRECTION_COUNTS as readonly number[]).includes(s.directions))
    throw new Error(`directions must be one of ${DIRECTION_COUNTS.join(', ')}`);
  if (!FORWARDS.includes(s.forward))
    throw new Error(`forward must be one of ${FORWARDS.join(', ')}`);
  if (!['auto', 'file', 'center'].includes(s.origin))
    throw new Error('origin must be auto, file or center');
  if (!['camera', 'sun'].includes(s.light)) throw new Error('light must be camera or sun');
  for (const slot of Object.values(s.paint))
    if (!PAINT_SLOTS.includes(slot))
      throw new Error(`paint slots are ${PAINT_SLOTS.join(', ')}, not "${slot}"`);
  return s;
}

/** The command that makes the same sheet without the page. */
export function command(s: Settings, model: string, animations: readonly string[]): string {
  const quote = (v: string): string =>
    /^[\w./:=,@+-]+$/.test(v) ? v : `'${v.replaceAll("'", "'\\''")}'`;
  const out = ['npx --yes --allow-git=all github:NoahWright87/3d-to-2d render', quote(model)];
  const flag = (name: string, value: unknown, usual: unknown): void => {
    if (value !== usual) out.push(`--${name} ${quote(String(value))}`);
  };
  for (const a of animations) out.push(`--animations ${quote(a)}`);
  if (s.clip) out.push(`--clips ${quote(s.clip)}`);
  flag('pitch', s.pitch, DEFAULTS.pitch);
  flag('start-angle', s.startAngle, DEFAULTS.startAngle);
  flag('directions', s.directions, DEFAULTS.directions);
  flag('forward', s.forward, DEFAULTS.forward);
  flag('fps', s.fps, DEFAULTS.fps);
  flag('px-per-meter', s.pxPerMeter, DEFAULTS.pxPerMeter);
  flag('height', s.height, null);
  flag('origin', s.origin, DEFAULTS.origin);
  flag('frame', s.frame, null);
  flag('columns', s.columns, null);
  flag('outline', s.outline, DEFAULTS.outline);
  flag('crease', s.crease, DEFAULTS.crease);
  flag('light', s.light, DEFAULTS.light);
  if (!s.inPlace) out.push('--root-motion');
  if (s.loop !== null) out.push(s.loop ? '--loop' : '--once');
  const paint = Object.entries(s.paint);
  if (paint.length) {
    for (const [material, slot] of paint) out.push(`--paint ${quote(`${material}=${slot}`)}`);
    const hex = PAINT_SLOTS.map((p) => s.colors[p].toString(16).padStart(6, '0'));
    out.push(`--colors ${hex.join(',')}`);
  }
  return out.join(' ');
}
