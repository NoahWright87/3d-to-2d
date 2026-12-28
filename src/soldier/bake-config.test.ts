import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { moveFrames, problems, type BakeConfig } from './bake-config';

const example = (): BakeConfig =>
  JSON.parse(readFileSync('examples/soldier-bake.json', 'utf8')) as BakeConfig;

it('takes the example', () => {
  expect(problems(example())).toEqual([]);
});

it('names what the kit does not have', () => {
  const config = example() as unknown as {
    expect: object;
    sheets: Record<string, object>;
  };
  config.expect = { pxPerMeter: 64, actions: { fire: 9 } };
  config.sheets.arms = { kind: 'arms', armor: 'light', gun: 'laser', moves: ['fly'] };
  config.sheets['../x'] = { kind: 'hat' };
  const said = problems(config as unknown as BakeConfig).join('\n');
  expect(said).toContain('sheet arms: unknown gun "laser"');
  expect(said).toContain('sheet arms: unknown move "fly" (known: stand, walk, fire)');
  expect(said).toContain('sheet ../x: use only letters');
  expect(said).toContain('sheet ../x: unknown kind "hat"');
  expect(said).toContain('expected pxPerMeter to be 64, but the kit has 100');
  expect(said).toContain('expected the length of fire to be 9, but the kit has 0.34');
});

it('counts frames that come out even when a game skips some', () => {
  const seconds = () => 1.3;
  expect(moveFrames({}, 24, seconds)).toBe(1);
  expect(moveFrames({ clip: 'Walk_Loop', loop: true }, 24, seconds)).toBe(30);
  expect(moveFrames({ clip: 'Go_Prone' }, 24, seconds)).toBe(31);
  expect(moveFrames({ clip: 'Death01', lying: true }, 24, seconds)).toBe(1);
});
