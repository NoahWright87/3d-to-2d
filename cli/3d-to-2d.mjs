#!/usr/bin/env node
/** The command line tool. What it can do: `--help`, and docs/CLI.md. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openTool } from './browser.mjs';
import { bakeSoldier, renderSoldier } from './soldier.mjs';
import { Stop, savePng } from './util.mjs';

const HELP = `Turn 3D models (.glb, .gltf, .fbx) into 2D sprite sheets. Runs a hidden Chrome.

  3d-to-2d render <model> [options]     make sprite sheets: PNG + JSON
  3d-to-2d inspect <model>              its animations, materials, bones and size, as JSON
  3d-to-2d library                      the built-in models, as JSON
  3d-to-2d props <recipes.json> --out <dir>       pictures of props put together from models
  3d-to-2d soldier bake --config <file> --out <dir>    bake a game's soldiers (docs/SOLDIER-KIT.md)
  3d-to-2d soldier render --out <dir>             every pose of the soldier kit, in layers

<model> is a file, or library:<id>.

render and inspect:
  --animations <file>     more animations, for the same skeleton (repeatable)

render:
  --out <dir>             where to save (default: sprites)
  --clips <a,b|all>       which animations (default: all; "none" for the model standing still)
  --view <name>           top (default), three-quarter, isometric or side
  --pitch <degrees>       any other camera: 90 straight down, 0 from the side
  --directions <n>        1 (default), 4, 8 or 16 ways it faces
  --start-angle <deg>     where the first one points, clockwise from right
  --forward <axis>        the front of the model in its file: +z (default), -z, +x, -x
  --fps <n>               frames per second (default 12)
  --px-per-meter <n>      scale (default 100)
  --height <metres>       make the model this tall, whatever its file says
  --origin <where>        what sits on the anchor: file or center (default: auto)
  --frame <px>            square frames of this size (default: the smallest that fits)
  --columns <n>           frames per row
  --outline <px>          outline width, 0 for none (default 1.75)
  --crease <px>           inner lines, 0 for none (default 0.9)
  --light <from>          camera (default) or sun (from the top left)
  --root-motion           let it walk off, instead of keeping it on the spot
  --loop | --once         whether the last frame is dropped (default: look at the animation)
  --paint <material=slot> let games repaint this material: primary, secondary or tertiary (repeatable)
  --colors <a,b,c>        colors for those slots, as hex: 6b7a44,b8a672,d9b13b

Set CHROME_PATH if Chrome isn't found.`;

const text = { type: /** @type {const} */ ('string') };
const many = { type: /** @type {const} */ ('string'), multiple: true };
const yes = { type: /** @type {const} */ ('boolean') };

const VIEWS = { top: [90, 0], 'three-quarter': [45, 0], isometric: [30, 45], side: [0, 0] };

/** @param {string[]} argv */
async function main(argv) {
  const { values: v, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { ...yes, short: 'h' },
      animations: many,
      out: text,
      clips: text,
      view: text,
      pitch: text,
      directions: text,
      'start-angle': text,
      forward: text,
      fps: text,
      'px-per-meter': text,
      height: text,
      origin: text,
      frame: text,
      columns: text,
      outline: text,
      crease: text,
      light: text,
      'root-motion': yes,
      loop: yes,
      once: yes,
      paint: many,
      colors: text,
      config: text,
      only: text,
      preview: text,
      points: yes,
      actions: yes,
    },
  });
  const [command, what] = positionals;
  if (v.help || !command) {
    console.log(HELP);
    return;
  }
  switch (command) {
    case 'library': {
      const file = new URL('../src/library/library.json', import.meta.url);
      console.log(JSON.stringify(JSON.parse(readFileSync(file, 'utf8')).models, null, 2));
      return;
    }
    case 'inspect':
      return withModel(what, v.animations, (_, found) => {
        console.log(JSON.stringify(found, null, 2));
      });
    case 'render':
      return withModel(what, v.animations, (page, found) => render(page, found, v));
    case 'props':
      if (!what) throw new Stop('Which recipes? 3d-to-2d props <recipes.json> --out <dir>');
      return props(what, v.out ?? 'sprites');
    case 'soldier':
      if (what === 'bake') return bakeSoldier(v);
      if (what === 'render') return renderSoldier(v);
      throw new Stop('soldier can "bake" or "render"');
    default:
      throw new Stop(`Unknown command "${command}". Try --help.`);
  }
}

/** A number given as an option, or undefined. */
function number(v, name) {
  if (v[name] === undefined) return undefined;
  const n = Number(v[name]);
  if (v[name] === '' || !Number.isFinite(n))
    throw new Stop(`--${name} must be a number, not "${v[name]}"`);
  return n;
}

function settingsFrom(v) {
  if (v.view && !(v.view in VIEWS))
    throw new Stop(`--view must be one of ${Object.keys(VIEWS).join(', ')}`);
  if (v.loop && v.once) throw new Stop('Use --loop or --once, not both.');
  const [pitch, startAngle] = VIEWS[v.view ?? 'top'];
  const paint = Object.fromEntries(
    (v.paint ?? []).map((p) => {
      const at = p.lastIndexOf('=');
      if (at < 1) throw new Stop(`--paint wants <material>=<slot>, not "${p}"`);
      return [p.slice(0, at), p.slice(at + 1)];
    }),
  );
  const colors = v.colors?.split(',').map((c) => {
    if (!/^#?[0-9a-f]{6}$/i.test(c)) throw new Stop(`--colors wants hex colors, not "${c}"`);
    return parseInt(c.replace('#', ''), 16);
  });
  if (colors && colors.length !== 3) throw new Stop('--colors wants three, with commas between');
  const settings = {
    pitch: number(v, 'pitch') ?? pitch,
    startAngle: number(v, 'start-angle') ?? startAngle,
    directions: number(v, 'directions'),
    forward: v.forward,
    fps: number(v, 'fps'),
    pxPerMeter: number(v, 'px-per-meter'),
    height: number(v, 'height'),
    origin: v.origin,
    frame: number(v, 'frame'),
    columns: number(v, 'columns'),
    outline: number(v, 'outline'),
    crease: number(v, 'crease'),
    light: v.light,
    inPlace: v['root-motion'] ? false : undefined,
    loop: v.loop ? true : v.once ? false : undefined,
    paint,
    colors: colors && { primary: colors[0], secondary: colors[1], tertiary: colors[2] },
  };
  return Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined));
}

async function render(page, found, v) {
  const settings = settingsFrom(v);
  const names = found.clips.map((c) => c.name);
  let clips = [null];
  if (v.clips !== 'none' && names.length) {
    clips = !v.clips || v.clips === 'all' ? names : v.clips.split(',');
    const unknown = clips.filter((c) => !names.includes(c));
    if (unknown.length)
      throw new Stop(`No animation "${unknown.join('", "')}". There are: ${names.join(', ')}`);
  } else if (v.clips && v.clips !== 'none' && v.clips !== 'all')
    throw new Stop(`${found.name} has no animations. Add some with --animations <file>.`);
  const out = v.out ?? 'sprites';
  mkdirSync(out, { recursive: true });
  for (const clip of clips) {
    const { files, info } = await page.evaluate((s) => window.convert3d.convert(s), {
      ...settings,
      clip,
    });
    for (const [name, data] of Object.entries(files)) savePng(join(out, name), data);
    writeFileSync(join(out, `${info.name}.json`), `${JSON.stringify(info, null, 2)}\n`);
    console.log(
      `${join(out, `${info.name}.png`)}: ${info.frames} frames × ${info.directions.length} directions, ` +
        `${info.frameWidth} × ${info.frameHeight} px`,
    );
  }
}

/** Open a model in a hidden browser, and hand it to `use`. */
async function withModel(model, animations, use) {
  if (!model) throw new Stop('Which model? Give a file, or library:<id> (see: 3d-to-2d library).');
  const tool = await openTool();
  try {
    const page = await tool.page('index.html?api', 'convert3d');
    const what = model.startsWith('library:') ? model : tool.share(model);
    let found = await page.evaluate((w) => window.convert3d.load(w), what);
    for (const file of animations ?? [])
      found = await page.evaluate((f) => window.convert3d.addAnimations(f), tool.share(file));
    for (const warning of found.warnings) console.error(`note: ${warning}`);
    await use(page, found);
  } finally {
    await tool.close();
  }
}

async function props(file, out) {
  const recipes = JSON.parse(readFileSync(file, 'utf8'));
  const tool = await openTool();
  try {
    const page = await tool.page('index.html?api', 'convert3d');
    // Models next to the recipes; anything else is looked for in the library.
    const models = new Set(
      Object.values(recipes.props).flatMap((p) => p.parts.map((q) => q.model)),
    );
    const files = [...models].flatMap((name) => {
      const path = resolve(dirname(file), name);
      return tool.exists(path) ? [{ ...tool.share(path)[0], name }] : [];
    });
    const pictures = await page.evaluate(
      ([r, f]) => window.convert3d.props(r, f),
      [recipes, files],
    );
    mkdirSync(out, { recursive: true });
    for (const [name, data] of Object.entries(pictures)) savePng(join(out, `${name}.png`), data);
    console.log(`${Object.keys(pictures).length} pictures from ${basename(file)} in ${out}`);
  } finally {
    await tool.close();
  }
}

main(process.argv.slice(2)).catch((error) => {
  // Playwright wraps what the page said in its own words.
  const said = String(error?.message ?? error);
  const inner = /(?:page\.evaluate: )?(?:\w*Error: )?([^\n]*)/.exec(said)?.[1] ?? said;
  if (
    error instanceof Stop ||
    said.startsWith('page.evaluate:') ||
    error?.code?.startsWith?.('ERR_PARSE')
  )
    console.error(`3d-to-2d: ${inner}`);
  else console.error(error);
  process.exitCode = 1;
});
