/**
 * Where the sprite camera is, and which ways the model faces. World axes: +x is right on the
 * sprite, +y is up, +z comes toward the viewer (down on the sprite, seen from above).
 */
import { Vector3 } from 'three';

export const VIEWS = {
  top: { label: 'Top-down', pitch: 90, startAngle: 0 },
  'three-quarter': { label: 'Three-quarter', pitch: 45, startAngle: 0 },
  isometric: { label: 'Isometric (2:1)', pitch: 30, startAngle: 45 },
  side: { label: 'Side', pitch: 0, startAngle: 0 },
} as const satisfies Record<string, { label: string; pitch: number; startAngle: number }>;
export type ViewId = keyof typeof VIEWS;
export const VIEW_IDS = Object.keys(VIEWS) as ViewId[];

export const DIRECTION_COUNTS = [1, 4, 8, 16] as const;

/** Which way the model file's own front points. glTF says +z. */
export const FORWARDS = ['+z', '-z', '+x', '-x'] as const;
export type Forward = (typeof FORWARDS)[number];

export interface Camera {
  /** Unit vectors in the world: right and up on the sprite, and from the model to the camera. */
  right: Vector3;
  up: Vector3;
  toCamera: Vector3;
}

/** A camera `pitch` degrees above the horizon: 90 looks straight down, 0 straight from the side. */
export function cameraAt(pitch: number): Camera {
  const p = (pitch * Math.PI) / 180;
  return {
    right: new Vector3(1, 0, 0),
    up: new Vector3(0, Math.cos(p), -Math.sin(p)),
    toCamera: new Vector3(0, Math.sin(p), Math.cos(p)),
  };
}

const NAMES = ['e', 'ese', 'se', 'sse', 's', 'ssw', 'sw', 'wsw'];
const MORE = ['w', 'wnw', 'nw', 'nnw', 'n', 'nne', 'ne', 'ene'];
const COMPASS = [...NAMES, ...MORE];

export interface Direction {
  /** Degrees clockwise on the ground from facing right: how games with y pointing down count. */
  angle: number;
  /** Compass name with north away from the viewer: `e` faces right, `s` faces the viewer. */
  name: string;
}

export function directions(count: number, startAngle: number): Direction[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (((startAngle + (i * 360) / count) % 360) + 360) % 360;
    const at = angle / 22.5;
    return { angle, name: Number.isInteger(at) ? COMPASS[at]! : `${Math.round(angle)}deg` };
  });
}

/** Rotation about +y that turns a model whose front is `forward` to face `angle`. */
export function yawFor(angle: number, forward: Forward): number {
  const front = { '+x': 0, '+z': 90, '-x': 180, '-z': 270 }[forward];
  return ((front - angle) * Math.PI) / 180;
}
