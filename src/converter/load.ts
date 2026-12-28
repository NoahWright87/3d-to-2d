/** Opens the 3D files people have: .glb, .gltf (with its .bin and textures) and .fbx. */
import {
  LoadingManager,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type AnimationClip,
  type BufferGeometry,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** A file by name, and where its bytes are: a blob: URL, or one on this site. */
export interface Source {
  name: string;
  url: string;
}

export interface Opened {
  name: string;
  root: Object3D;
  clips: AnimationClip[];
  /** Metres per unit in the file. */
  unit: number;
  /** What didn't go right, but doesn't stop us. */
  warnings: string[];
}

const MODEL_FILE = /\.(glb|gltf|fbx)$/i;
const base = (path: string): string => decodeURIComponent(path).split(/[\\/]/).pop()!.toLowerCase();

export const isModel = (name: string): boolean => MODEL_FILE.test(name);
/** A file's name without folders or extension, fit for a file name. */
export const plainName = (name: string): string =>
  base(name)
    .replace(/(\.gltf)?\.\w+$/, '')
    .replace(/[^\w-]+/g, '_') || 'model';

/**
 * Open every model among `files`; the others are what those models refer to. `matte`: swap shiny
 * materials for plain ones.
 */
export async function openFiles(
  files: readonly Source[],
  { matte = true } = {},
): Promise<Opened[]> {
  const models = files.filter((f) => isModel(f.name));
  if (!models.length)
    throw new Error(
      'No 3D model there. Use .glb, .gltf or .fbx (from Blender: File → Export → glTF 2.0).',
    );
  return Promise.all(models.map((m) => open(m, files, matte)));
}

async function open(model: Source, files: readonly Source[], matte: boolean): Promise<Opened> {
  const manager = new LoadingManager();
  const missing = new Set<string>();
  const local = model.url.startsWith('blob:');
  const beside = new Map(files.map((f) => [base(f.name), f.url]));
  manager.setURLModifier((url) => {
    if (url === model.url || url.startsWith('data:')) return url;
    // Textures inside a .glb are blobs of their own.
    const own = url.startsWith('blob:') && !beside.has(base(url));
    if (own && /^blob:[a-z+]+:\/\/[^/]+\/[\w-]{36}$/.test(url)) return url;
    const found = beside.get(base(url));
    if (!found && local) missing.add(base(url));
    return found ?? url;
  });
  manager.onError = (url) => {
    // A blob: URL is one we already named above, or the model itself.
    if (!url.startsWith('blob:')) missing.add(base(url));
  };
  const settled = new Promise<void>((done) => (manager.onLoad = done));
  try {
    if (/\.fbx$/i.test(model.name)) {
      const root = await new FBXLoader(manager).loadAsync(model.url);
      // Textures go on loading after the model is there.
      await Promise.race([settled, new Promise((done) => setTimeout(done, 5000))]);
      const { unitScaleFactor = 1 } = root.userData as { unitScaleFactor?: number };
      return finish(model.name, root, root.animations, unitScaleFactor / 100, missing, matte);
    }
    const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
    const { scene, animations } = await loader.loadAsync(model.url);
    return finish(model.name, scene, animations, 1, missing, matte);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    if (missing.size)
      throw new Error(
        `${model.name} needs ${[...missing].join(', ')}. Select those files together with it, or export a single .glb.`,
        { cause: error },
      );
    if (/DRACO/i.test(why))
      throw new Error(`${model.name} uses Draco compression. Export it again without it.`, {
        cause: error,
      });
    if (/KTX2|basisu/i.test(why))
      throw new Error(`${model.name} has KTX2 textures. Export it again with PNG or JPEG.`, {
        cause: error,
      });
    throw new Error(`${model.name} could not be read: ${why}`, { cause: error });
  }
}

function finish(
  name: string,
  root: Object3D,
  clips: AnimationClip[],
  unit: number,
  missing: ReadonlySet<string>,
  matte: boolean,
): Opened {
  const unwanted: Object3D[] = [];
  const remade = new Map<Material, Material>();
  const names = new Set<string>();
  root.traverse((o) => {
    if ('isLight' in o || 'isCamera' in o || 'isLine' in o || 'isPoints' in o) unwanted.push(o);
    if (!(o instanceof Mesh)) return;
    const geometry = o.geometry as BufferGeometry;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    o.frustumCulled = false; // an animation moves it away from where it was
    if (!matte) return;
    const own = o.material as Material | Material[];
    o.material = Array.isArray(own)
      ? own.map((m) => remake(m, remade, names))
      : remake(own, remade, names);
  });
  for (const o of unwanted) o.removeFromParent();
  return {
    name: plainName(name),
    root,
    clips,
    unit,
    warnings: missing.size ? [`Missing textures: ${[...missing].join(', ')}`] : [],
  };
}

/** Matte versions of the file's materials: metal and gloss only turn to noise in a small sprite. */
function remake(own: Material, done: Map<Material, Material>, names: Set<string>): Material {
  const known = done.get(own);
  if (known) return known;
  const from = own as MeshStandardMaterial;
  const shared = {
    color: from.color,
    map: from.map,
    alphaMap: from.alphaMap,
    alphaTest: from.alphaTest,
    transparent: from.transparent,
    opacity: from.opacity,
    side: from.side,
    vertexColors: from.vertexColors,
  };
  const made =
    own instanceof MeshBasicMaterial
      ? new MeshBasicMaterial(shared)
      : new MeshLambertMaterial({
          ...shared,
          flatShading: from.flatShading ?? false,
          normalMap: from.normalMap ?? null,
          ...(from.emissive
            ? {
                emissive: from.emissive,
                emissiveMap: from.emissiveMap,
                emissiveIntensity: from.emissiveIntensity,
              }
            : {}),
        });
  let name = own.name || 'material';
  for (let n = 2; names.has(name); n++) name = `${own.name || 'material'} ${n}`;
  names.add(name);
  made.name = name;
  done.set(own, made);
  return made;
}
