import { AnimationClip, Bone, Group, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three';
import { describe, expect, it } from 'vitest';
import { cameraAt, directions, yawFor } from '../core/view';
import { frameTimes } from '../core/timing';
import { boneKey, isLoop, matchClips } from './clips';
import { plainName } from './load';
import { DEFAULTS, command, complete } from './settings';
import { corner, layOut } from './sheet';

describe('directions', () => {
  it('start to the right and go clockwise, named by compass', () => {
    expect(directions(4, 0).map((d) => d.name)).toEqual(['e', 's', 'w', 'n']);
    expect(directions(4, 45).map((d) => d.name)).toEqual(['se', 'sw', 'nw', 'ne']);
    expect(directions(8, 0)[1]).toEqual({ angle: 45, name: 'se' });
    expect(directions(1, 10)[0]!.name).toBe('10deg');
  });

  it('turn whatever the file calls front to the angle', () => {
    // A model facing +z seen from the side needs a quarter turn to face right.
    expect(yawFor(0, '+z')).toBeCloseTo(Math.PI / 2);
    expect(yawFor(0, '+x')).toBeCloseTo(0);
    expect(yawFor(90, '+z')).toBeCloseTo(0);
  });

  it('looks straight down at 90 degrees and level at 0', () => {
    expect(cameraAt(90).toCamera.y).toBeCloseTo(1);
    expect(cameraAt(90).up.z).toBeCloseTo(-1);
    expect(cameraAt(0).toCamera.z).toBeCloseTo(1);
    expect(cameraAt(0).up.y).toBeCloseTo(1);
  });
});

describe('a sheet', () => {
  const rest = {
    name: 'x',
    frameWidth: 100,
    frameHeight: 50,
    fps: 12,
    loop: true,
    anchor: { x: 50, y: 25 },
    pxPerMeter: 100,
    pitch: 90,
  };

  it('starts every direction on a row of its own', () => {
    const info = layOut({ ...rest, frames: 5, columns: 3, facing: directions(4, 0) });
    expect([info.columns, info.rows]).toEqual([3, 8]);
    expect(info.directions.map((d) => d.start)).toEqual([0, 6, 12, 18]);
    expect(corner(info, 1, 4)).toEqual([100, 150]);
  });

  it('refuses what a browser cannot draw', () => {
    const make = () =>
      layOut({ ...rest, frameHeight: 2048, frames: 5, columns: 1, facing: directions(16, 0) });
    expect(make).toThrow(/Use fewer directions/);
  });

  it('samples loops without repeating the first frame, and others to the end', () => {
    expect(frameTimes(1, 4, true)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(frameTimes(1, 5, false)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });
});

describe('animations from another file', () => {
  const skeleton = (names: readonly string[], length: number): Group => {
    const root = new Group();
    let at: Group | Bone = root;
    for (const name of names) {
      const bone = new Bone();
      bone.name = name;
      bone.position.y = length;
      at.add(bone);
      at = bone;
    }
    return root;
  };
  const turning = (bone: string, last = [0, 0, 0, 1]) =>
    new QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 1], [0, 0, 0, 1, ...last]);

  it('find bones whatever prefix they have', () => {
    expect(boneKey('mixamorig:LeftArm')).toBe(boneKey('mixamorigLeftArm'));
    expect(boneKey('Left_Arm')).toBe('leftarm');
  });

  it('move only the topmost bone, by the difference in size', () => {
    const from = skeleton(['mixamorig:Hips', 'mixamorig:Spine'], 100);
    const to = skeleton(['Hips', 'Spine'], 1);
    const clip = new AnimationClip('walk', 1, [
      new VectorKeyframeTrack('mixamorig:Hips.position', [0, 1], [0, 100, 0, 0, 100, 50]),
      new VectorKeyframeTrack('mixamorig:Spine.position', [0, 1], [0, 1, 0, 0, 1, 0]),
      turning('mixamorig:Spine'),
    ]);
    // three.js takes the colon out of names when it opens a file.
    from.traverse((o) => (o.name = o.name.replace(':', '')));
    for (const t of clip.tracks) t.name = t.name.replace(':', '');
    const { clips, matched, animated } = matchClips([clip], from, to);
    expect([matched, animated]).toEqual([2, 2]);
    expect(clips[0]!.tracks).toHaveLength(2);
    expect(Array.from(clips[0]!.tracks[0]!.values)).toEqual([0, 1, 0, 0, 1, 0.5]);
  });

  it('say which bones the model lacks', () => {
    const clip = new AnimationClip('a', 1, [turning('Hips'), turning('Tail')]);
    const found = matchClips([clip], skeleton(['Hips', 'Tail'], 1), skeleton(['Hips'], 1));
    expect(found).toMatchObject({ animated: 2, matched: 1, missing: ['Tail'] });
  });

  it('repeat when they end as they began', () => {
    expect(isLoop(new AnimationClip('a', 1, [turning('Hips')]))).toBe(true);
    expect(isLoop(new AnimationClip('a', 1, [turning('Hips', [0, 0.7, 0, 0.7])]))).toBe(false);
  });
});

describe('settings', () => {
  it('fill in what is left out and refuse nonsense in words', () => {
    expect(complete({ fps: 24 })).toEqual({ ...DEFAULTS, fps: 24 });
    expect(() => complete({ directions: 5 })).toThrow('directions must be one of 1, 4, 8, 16');
    expect(() => complete({ pitch: 120 })).toThrow('pitch must be from 0 to 90');
    expect(() => complete({ frame: 0 })).toThrow('frame must be a whole number');
  });

  it('become a command, with only what differs from usual', () => {
    expect(command({ ...DEFAULTS, clip: "Bob's walk", directions: 8 }, 'a.glb', ['b.fbx'])).toBe(
      "npx --yes --allow-git=all github:NoahWright87/3d-to-2d render a.glb --animations b.fbx --clips 'Bob'\\''s walk' --directions 8",
    );
  });
});

it('names sheets after the file, safely', () => {
  expect(plainName('C:\\models\\My Hero (1).glb')).toBe('my_hero_1_');
  expect(plainName('box_large.gltf.glb')).toBe('box_large');
});
