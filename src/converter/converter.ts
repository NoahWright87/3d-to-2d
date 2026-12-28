/** The converter without a page around it: a model, its animations, and sheets made from them. */
import {
  AnimationMixer,
  Box3,
  Color,
  Group,
  LoopOnce,
  Mesh,
  Vector3,
  type AnimationAction,
  type AnimationClip,
  type Material,
  type MeshLambertMaterial,
  type Object3D,
  type SkinnedMesh,
  type Texture,
} from 'three';
import { SpriteRenderer, type Shot, type SpriteLayer } from '../core/sprite-renderer';
import { frameTimes } from '../core/timing';
import { cameraAt, directions, yawFor, type Direction } from '../core/view';
import { carrier, isLoop, matchClips, worldAt } from './clips';
import { openFiles, type Opened, type Source } from './load';
import { complete, type Settings } from './settings';
import { layOut, type SheetInfo } from './sheet';

/** Clear px left around the model, for its outline and rounding. */
const MARGIN = 3;
/** Points looked at per moment when measuring; more only cost time. */
const MOST_POINTS = 30_000;

export interface Inspection {
  name: string;
  clips: { name: string; seconds: number; loop: boolean }[];
  materials: string[];
  bones: string[];
  /** Metres: along the ground, up, and along the ground again, as it stands in its file. */
  size: [number, number, number];
  triangles: number;
  warnings: string[];
}

interface Room {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Toward the camera. */
  z0: number;
  z1: number;
}

export interface Plan {
  settings: Settings;
  info: SheetInfo;
  facing: Direction[];
  times: number[];
  shot: Shot;
}

export class Converter {
  /** Turns, then moves, then sizes the model. */
  readonly root = new Group();
  private readonly place = new Group();
  private model: Opened | null = null;
  private mixer: AnimationMixer | null = null;
  private clips: AnimationClip[] = [];
  private action: AnimationAction | null = null;
  private materials: Material[] = [];
  private readonly looks = new Map<Material, { color: Color; map: Texture | null }>();
  /** As the file has it, before any of our own sizing. */
  private box = new Box3();
  private drift = { from: new Vector3(), by: new Vector3(), carried: false };
  private renderer: SpriteRenderer | null = null;

  constructor() {
    this.root.add(this.place);
  }

  get loaded(): boolean {
    return this.model !== null;
  }

  /** Open a model. More than one at once: the first with a body is it, the others are animations. */
  async load(files: readonly Source[]): Promise<Inspection> {
    const opened = await openFiles(files);
    const at = Math.max(
      0,
      opened.findIndex((o) => triangles(o.root) > 0),
    );
    const model = opened[at]!;
    if (!triangles(model.root))
      throw new Error(
        `${model.name} has no 3D shape in it, only animations. Open a model first, then add this to it.`,
      );
    this.place.clear().add(model.root);
    this.model = model;
    this.mixer = new AnimationMixer(model.root);
    this.clips = [];
    this.action = null;
    this.materials = [];
    this.looks.clear();
    model.root.updateMatrixWorld(true);
    this.addClips(model.clips, model.name);
    model.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      for (const m of [o.material].flat() as MeshLambertMaterial[]) {
        if (this.looks.has(m)) continue;
        this.materials.push(m);
        this.looks.set(m, { color: m.color.clone(), map: m.map });
      }
    });
    this.root.rotation.y = 0;
    this.place.position.set(0, 0, 0);
    this.place.scale.setScalar(1);
    this.root.updateMatrixWorld(true);
    this.box = boxOf(model.root);
    for (const other of opened) if (other !== model) this.use(other);
    return this.inspect();
  }

  /** Animations from other files. Refuses ones made for a different skeleton. */
  async addAnimations(files: readonly Source[]): Promise<Inspection> {
    if (!this.model) throw new Error('Open a model first.');
    for (const opened of await openFiles(files)) this.use(opened);
    return this.inspect();
  }

  private use(from: Opened): void {
    const { clips, animated, matched, missing } = matchClips(
      from.clips,
      from.root,
      this.model!.root,
    );
    if (!from.clips.length) throw new Error(`${from.name} has no animations in it.`);
    if (matched < animated / 2)
      throw new Error(
        `${from.name} is for a different skeleton: the model has only ${matched} of the ${animated} parts it moves (no ${missing.slice(0, 4).join(', ')}…). Retarget it in Blender or Mixamo first.`,
      );
    if (missing.length)
      this.model!.warnings.push(
        `${from.name}: the model has ${matched} of ${animated} bones; without ${missing.join(', ')}`,
      );
    this.addClips(clips, from.name);
  }

  private addClips(clips: readonly AnimationClip[], file: string): void {
    // Mixamo calls every clip the same; the file's name says more.
    const vague = /^(.*mixamo\.com.*|take ?0*1|animation|)$/i;
    for (const clip of clips) {
      const name = vague.test(clip.name) ? file : clip.name;
      clip.name = name;
      for (let n = 2; this.clips.some((c) => c.name === clip.name); n++) clip.name = `${name} ${n}`;
      this.clips.push(clip);
    }
  }

  inspect(): Inspection {
    const { model } = this;
    if (!model) throw new Error('Open a model first.');
    const bones: string[] = [];
    model.root.traverse((o) => 'isBone' in o && bones.push(o.name));
    const size = this.box.getSize(new Vector3()).multiplyScalar(model.unit);
    const warnings = [...model.warnings];
    if (size.y > 30 || Math.max(size.x, size.y, size.z) < 0.05)
      warnings.push(
        `It is ${round(size.y)} m tall. If that is wrong, set the height in metres instead of re-exporting.`,
      );
    return {
      name: model.name,
      clips: this.clips.map((c) => ({ name: c.name, seconds: round(c.duration), loop: isLoop(c) })),
      materials: this.materials.map((m) => m.name),
      bones,
      size: [round(size.x), round(size.y), round(size.z)],
      triangles: triangles(model.root),
      warnings,
    };
  }

  private clipOf(s: Settings): AnimationClip | null {
    if (s.clip === null) return null;
    const clip = this.clips.find((c) => c.name === s.clip);
    if (!clip)
      throw new Error(
        `No animation "${s.clip}". There are: ${this.clips.map((c) => c.name).join(', ') || 'none'}`,
      );
    return clip;
  }

  seconds(s: Settings): number {
    return this.clipOf(s)?.duration ?? 0;
  }

  /** Size, place and paint the model, and get its animation ready. */
  setUp(s: Settings): void {
    const { model, mixer } = this;
    if (!model || !mixer) throw new Error('Open a model first.');
    const scale = s.height ? s.height / (this.box.max.y - this.box.min.y || 1) : model.unit;
    const middle = this.box.getCenter(new Vector3());
    const rigged = this.inspectRigged();
    const center = s.origin === 'center' || (s.origin === 'auto' && !rigged);
    this.place.scale.setScalar(scale);
    this.place.position.set(0, 0, 0);
    if (center)
      this.place.position.set(-middle.x, -this.box.min.y, -middle.z).multiplyScalar(scale);

    for (const m of this.materials as MeshLambertMaterial[]) {
      const slot = s.paint[m.name];
      const own = this.looks.get(m)!;
      m.userData.paint = slot ? { slot, light: 1 } : undefined;
      m.color.copy(slot ? new Color(s.colors[slot]) : own.color);
      const map = slot ? null : own.map;
      if (m.map !== map) {
        m.map = map;
        m.needsUpdate = true;
      }
    }
    for (const name of Object.keys(s.paint))
      if (!this.materials.some((m) => m.name === name))
        throw new Error(
          `No material "${name}" to paint. There are: ${this.materials.map((m) => m.name).join(', ')}`,
        );

    const clip = this.clipOf(s);
    if (this.action?.getClip() !== clip) {
      mixer.stopAllAction();
      this.action = null;
      if (clip) {
        this.action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
        this.action.clampWhenFinished = true;
      }
    }
    this.drift.carried = false;
    this.root.rotation.y = 0;
    const node = clip && s.inPlace ? carrier(clip, model.root) : null;
    if (clip && node) {
      const at = (time: number): Vector3 => {
        this.strike(time);
        return worldAt(node).sub(this.root.position);
      };
      const from = at(0);
      this.drift = { from, by: at(clip.duration).sub(from).setY(0), carried: true };
    }
    this.strike(0);
  }

  private inspectRigged(): boolean {
    let rigged = false;
    this.model!.root.traverse((o) => (rigged ||= 'isSkinnedMesh' in o));
    return rigged;
  }

  /** Put the model `time` seconds into its animation, turned `yaw` radians. */
  strike(time: number, yaw = 0): void {
    const { action, drift } = this;
    this.root.position.set(0, 0, 0);
    if (action) {
      action.enabled = true;
      action.paused = false;
      action.time = Math.min(Math.max(time, 0), action.getClip().duration);
      this.mixer!.update(0);
      if (drift.carried) {
        const part = action.time / action.getClip().duration;
        this.root.position.copy(drift.by).multiplyScalar(-part).applyAxisAngle(UP, yaw);
      }
    }
    this.root.rotation.y = yaw;
    this.root.updateMatrixWorld(true);
  }

  /** Work out the sheet: how many frames, how big, and where the camera goes. */
  plan(given: Partial<Settings>): Plan {
    const settings = complete(given);
    this.setUp(settings);
    const clip = this.clipOf(settings);
    const loop = settings.loop ?? (clip ? isLoop(clip) : false);
    const times = clip ? frameTimes(clip.duration, settings.fps, loop) : [0];
    const facing = directions(settings.directions, settings.startAngle);
    const camera = cameraAt(settings.pitch);
    const room = this.room(settings, facing, times);

    const px = settings.pxPerMeter;
    const even = (v: number): number => Math.max(8, Math.ceil(v / 8) * 8);
    const margin = MARGIN + settings.outline;
    const reach = Math.max(-room.x0, room.x1, 0) * px + margin;
    let width = even(reach * 2);
    // From above, games turn the sprite about its middle, so the origin has to be there.
    const above = settings.pitch === 90;
    let height = above
      ? even((Math.max(-room.y0, room.y1, 0) * px + margin) * 2)
      : even((room.y1 - room.y0) * px + margin * 2);
    if (above) width = height = Math.max(width, height);
    const { frame } = settings;
    if (frame !== null && (frame < width - 7 || frame < height - 7))
      throw new Error(
        `Frames of ${frame} px are too small: this needs ${width} × ${height}. Lower the pixels per metre, or leave the frame size on automatic.`,
      );
    if (frame !== null) width = height = frame;
    // The middle of the frame, in whole px above the origin, so the anchor is a whole px too.
    const lift = above ? 0 : Math.round(((room.y0 + room.y1) / 2) * px);
    const eye = camera.up
      .clone()
      .multiplyScalar(lift / px)
      .addScaledVector(camera.toCamera, room.z1 + 0.05);
    const depth = room.z1 - room.z0 + 0.1;
    return {
      settings,
      facing,
      times,
      info: layOut({
        name: [this.model!.name, clip?.name]
          .filter(Boolean)
          .join('_')
          .replace(/[^\w-]+/g, '_'),
        frameWidth: width,
        frameHeight: height,
        frames: times.length,
        fps: settings.fps,
        loop,
        facing,
        columns: settings.columns,
        anchor: { x: width / 2, y: height / 2 + lift },
        pxPerMeter: px,
        pitch: settings.pitch,
      }),
      shot: {
        width,
        height,
        pxPerMeter: px,
        camera,
        eye,
        depth,
        outline: settings.outline,
        crease: settings.crease,
        // Six px of depth, but never less than the depth picture can tell apart.
        creaseMeters: Math.max(6 / px, (depth / 255) * 3),
        ...(settings.light === 'sun'
          ? {
              light: camera.right
                .clone()
                .multiplyScalar(-0.55)
                .addScaledVector(camera.up, 0.75)
                .addScaledVector(camera.toCamera, 0.8),
            }
          : {}),
        backs: true,
      },
    };
  }

  /** One frame of a plan. */
  shoot({ facing, times, shot, settings }: Plan, direction: number, frame: number): SpriteLayer {
    this.strike(times[frame]!, yawFor(facing[direction]!.angle, settings.forward));
    this.renderer ??= new SpriteRenderer();
    return this.renderer.shoot(shot, this.root, [{ object: this.root }]);
  }

  /** The space the model takes up on screen, over every frame and direction. */
  private room(s: Settings, facing: readonly Direction[], times: readonly number[]): Room {
    const { right, up, toCamera } = cameraAt(s.pitch);
    const room: Room = {
      x0: Infinity,
      x1: -Infinity,
      y0: Infinity,
      y1: -Infinity,
      z0: Infinity,
      z1: -Infinity,
    };
    const yaws = facing.map((d) => yawFor(d.angle, s.forward));
    const at = new Vector3();
    const turned = new Vector3();
    for (const time of times) {
      this.strike(time);
      eachPoint(this.root, at, () => {
        for (const yaw of yaws) {
          turned.copy(at).applyAxisAngle(UP, yaw);
          const [x, y, z] = [turned.dot(right), turned.dot(up), turned.dot(toCamera)];
          if (x < room.x0) room.x0 = x;
          if (x > room.x1) room.x1 = x;
          if (y < room.y0) room.y0 = y;
          if (y > room.y1) room.y1 = y;
          if (z < room.z0) room.z0 = z;
          if (z > room.z1) room.z1 = z;
        }
      });
    }
    return room;
  }
}

const UP = new Vector3(0, 1, 0);
const round = (v: number): number => Math.round(v * 1000) / 1000;

function eachMesh(root: Object3D, use: (mesh: Mesh) => void): void {
  root.traverse((o) => o instanceof Mesh && use(o));
}

function triangles(root: Object3D): number {
  let count = 0;
  eachMesh(root, ({ geometry }) => {
    count += (geometry.index ?? geometry.attributes.position)!.count / 3;
  });
  return Math.round(count);
}

/** Every corner of the model where it is now, bones and all, into `at`. */
function eachPoint(root: Object3D, at: Vector3, use: () => void): void {
  let total = 0;
  eachMesh(root, (m) => (total += m.geometry.attributes.position!.count));
  const step = Math.max(1, Math.ceil(total / MOST_POINTS));
  eachMesh(root, (mesh) => {
    if ('isSkinnedMesh' in mesh) (mesh as SkinnedMesh).skeleton.update();
    const { count } = mesh.geometry.attributes.position!;
    for (let i = 0; i < count; i += step) {
      mesh.getVertexPosition(i, at).applyMatrix4(mesh.matrixWorld);
      use();
    }
  });
}

function boxOf(root: Object3D): Box3 {
  const box = new Box3();
  const at = new Vector3();
  eachPoint(root, at, () => box.expandByPoint(at));
  return box;
}
