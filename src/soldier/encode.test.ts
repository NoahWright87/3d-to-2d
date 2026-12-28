import { expect, it } from 'vitest';
import { encodeSheet, type RawFrame } from './encode';

it('packs frames into numbered colors, and equal frames once', () => {
  const frame = (set: string, color: number[], mask: number[]): RawFrame => ({
    set,
    x: -2,
    y: -1,
    w: 2,
    h: 1,
    bare: Uint8Array.from([...color, 0, 0, 0, 0]),
    mask: Uint8Array.from([...mask, 0, 0, 0, 0]),
  });
  const { info, pixels } = encodeSheet(
    [
      frame('body.stand', [100, 100, 100, 255], [255, 0, 0, 255]),
      frame('body.walk', [100, 100, 100, 255], [0, 255, 0, 255]),
      frame('body.jog', [100, 100, 100, 255], [255, 0, 0, 255]),
    ],
    32,
  );
  expect(info.frames).toHaveLength(2);
  expect(info.sets['body.jog']).toEqual(info.sets['body.stand']);
  const [x, y] = info.frames[info.sets['body.walk']![0]!]!;
  const at = y! * 1024 + x!;
  expect(info.palette[pixels[at]! / 8]).toEqual([100, 100, 100, 255, 0, 255, 0]);
  expect(info.palette[pixels[at + 1]! / 8]).toEqual([0, 0, 0, 0, 0, 0, 0]);
});
