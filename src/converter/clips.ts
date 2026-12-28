/** Animations: from the model's own file, or put on it from another one with the same skeleton. */
import { AnimationClip, Quaternion, Vector3, type KeyframeTrack, type Object3D } from 'three';

export interface Match {
  clips: AnimationClip[];
  /** Bones the animations move, and how many of those the model has. */
  animated: number;
  matched: number;
  missing: string[];
}

/** `mixamorig:LeftArm`, `mixamorigLeftArm` and `Left_Arm` are the same bone. */
export const boneKey = (name: string): string =>
  name
    .replace(/^.*[|:]/, '')
    .replace(/^mixamorig\d*/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

const split = (track: string): [node: string, property: string] => {
  const dot = track.lastIndexOf('.');
  return [track.slice(0, dot), track.slice(dot + 1)];
};

/**
 * Point `clips` at `model`'s bones, by name. Turns are copied as they are, so both skeletons must
 * be the same kind. Only the topmost bone is also moved, by the difference in size.
 */
export function matchClips(
  clips: readonly AnimationClip[],
  from: Object3D,
  model: Object3D,
): Match {
  const bones = new Map<string, Object3D>();
  const nodes = new Map<string, Object3D>();
  model.traverse((o) => {
    if (!o.name) return;
    const kind = 'isBone' in o ? bones : nodes;
    if (!kind.has(boneKey(o.name))) kind.set(boneKey(o.name), o);
  });
  const find = (name: string): Object3D | undefined =>
    bones.get(boneKey(name)) ?? nodes.get(boneKey(name));
  const depth = (o: Object3D): number => (o.parent ? depth(o.parent) + 1 : 0);

  const animated = new Set<string>();
  const missing = new Set<string>();
  const made = clips.map((clip) => {
    const moved = clip.tracks.filter((t) => split(t.name)[1] === 'position');
    const top = moved
      .map((t) => find(split(t.name)[0]))
      .filter((o) => o !== undefined && 'isBone' in o)
      .sort((a, b) => depth(a!) - depth(b!))[0];
    const tracks: KeyframeTrack[] = [];
    for (const track of clip.tracks) {
      const [node, property] = split(track.name);
      animated.add(boneKey(node));
      const target = find(node);
      if (!target) {
        missing.add(node);
        continue;
      }
      const own = track.clone();
      own.name = `${target.uuid}.${property}`;
      if (property === 'position') {
        if (target !== top) continue;
        const scale = sizeRatio(from.getObjectByName(node), target);
        own.values = own.values.map((v) => v * scale);
      } else if (property !== 'quaternion') continue;
      tracks.push(own);
    }
    return new AnimationClip(clip.name, clip.duration, tracks);
  });
  return {
    clips: made,
    animated: animated.size,
    matched: animated.size - missing.size,
    missing: [...missing],
  };
}

/** How much longer the way to a bone is on one skeleton than on another. */
function sizeRatio(from: Object3D | undefined, to: Object3D): number {
  const a = from?.position.length() ?? 0;
  const b = to.position.length();
  return a > 1e-6 && b > 1e-6 ? b / a : 1;
}

/** Does it end as it began? Going somewhere meanwhile is fine: that is a walk. */
export function isLoop(clip: AnimationClip): boolean {
  if (/loop/i.test(clip.name)) return true;
  const [a, b] = [new Quaternion(), new Quaternion()];
  let turning = 0;
  for (const { name, values, times } of clip.tracks) {
    if (!name.endsWith('.quaternion') || times.length < 2) continue;
    a.fromArray(values, 0).normalize();
    b.fromArray(values, values.length - 4).normalize();
    if (a.angleTo(b) > 0.06) return false;
    turning++;
  }
  return turning > 0;
}

/** The node that carries the whole model along, if a clip has one: the topmost that is moved. */
export function carrier(clip: AnimationClip, model: Object3D): Object3D | null {
  let best: Object3D | null = null;
  let least = Infinity;
  for (const { name } of clip.tracks) {
    const [node, property] = split(name);
    if (property !== 'position') continue;
    const found = findNode(model, node);
    let depth = 0;
    for (let o = found; o && o !== model; o = o.parent) depth++;
    if (found && depth < least) [best, least] = [found, depth];
  }
  return best;
}

function findNode(model: Object3D, id: string): Object3D | null {
  if (model.uuid === id || model.name === id) return model;
  for (const child of model.children) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export const worldAt = (o: Object3D): Vector3 => o.getWorldPosition(new Vector3());
