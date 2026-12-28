/** `3d-to-2d soldier …`: the soldier kit from the command line. docs/SOLDIER-KIT.md. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { openTool } from './browser.mjs';
import { Stop, savePng } from './util.mjs';

/** Pages baking side by side. */
const HANDS = 2;

/** @param {{ config?: string, out?: string, only?: string, preview?: string, points?: boolean }} v */
export async function bakeSoldier(v) {
  if (!v.config || !v.out) throw new Stop('soldier bake wants --config <file> and --out <dir>');
  const config = JSON.parse(readFileSync(v.config, 'utf8'));
  const { out } = v;
  const INDEX = join(out, 'pack.json');
  const tool = await openTool();
  try {
    const first = await tool.page('soldier.html', 'soldierKit');
    const wrong = await first.evaluate((c) => window.soldierKit.problems(c), config);
    if (wrong.length) throw new Stop(`${v.config} can't be baked:\n  - ${wrong.join('\n  - ')}`);
    const all = Object.keys(config.sheets);
    const wanted = v.only?.split(',') ?? all;
    const unknown = wanted.filter((id) => !all.includes(id));
    if (unknown.length) throw new Stop(`No sheet ${unknown.join(', ')} in ${v.config}`);

    mkdirSync(out, { recursive: true });
    const old = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : { sheets: {} };
    const sheets = { ...old.sheets };
    const save = () => {
      const kept = all.filter((id) => sheets[id]);
      const lines = kept.map((id) => `"${id}":${JSON.stringify(sheets[id])}`);
      writeFileSync(INDEX, `{"sheets":{\n${lines.join(',\n')}\n}}\n`);
    };

    if (v.points) {
      const missing = wanted.filter((id) => !sheets[id]);
      if (missing.length) throw new Stop(`Not baked yet: ${missing.join(', ')}`);
      for (const id of wanted) {
        const found = await first.evaluate(
          ([c, s]) => window.soldierKit.points(c, s),
          [config, id],
        );
        const { palette, frames, sets } = sheets[id];
        sheets[id] = { palette, frames, sets, ...found };
      }
      save();
      console.log(`Muzzles and joints of ${wanted.length} sheets`);
      return;
    }

    const queue = [...wanted];
    let bytes = 0;
    const work = async (page) => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const start = Date.now();
        const sheet = await page.evaluate(([c, s]) => window.soldierKit.bake(c, s), [config, id]);
        const file = greyPng(sheet);
        writeFileSync(join(out, `${id}.png`), file);
        sheets[id] = sheet.info;
        save();
        if (v.preview) {
          mkdirSync(v.preview, { recursive: true });
          savePng(join(v.preview, `${id}.png`), sheet.preview);
        }
        bytes += file.length;
        console.log(
          `${id}: ${sheet.info.frames.length} pictures for ${sheet.rendered} frames, ` +
            `${Math.round(file.length / 1024)} KB, ${Math.round((Date.now() - start) / 1000)} s`,
        );
      }
    };
    const more = Array.from({ length: Math.min(HANDS, wanted.length) - 1 }, () =>
      tool.page('soldier.html', 'soldierKit').then(work),
    );
    await Promise.all([work(first), ...more]);
    console.log(`${wanted.length} sheets, ${Math.round(bytes / 1024)} KB of images`);
  } finally {
    await tool.close();
  }
}

function greyPng({ width, height, pixels }) {
  const kind = { colorType: 0, inputColorType: 0, inputHasAlpha: false };
  const png = new PNG({ width, height, ...kind });
  png.data = Buffer.from(pixels, 'base64');
  return PNG.sync.write(png, { ...kind, deflateLevel: 9, filterType: 0 });
}

/** @param {{ out?: string, clips?: string, actions?: boolean }} v */
export async function renderSoldier(v) {
  const out = v.out ?? 'sprites';
  const tool = await openTool();
  try {
    const page = await tool.page('soldier.html', 'soldierKit');
    const ids = await page.evaluate(() => window.soldierKit.ids);
    const names = v.clips?.split(',') ?? [];
    const unknown = names.filter((n) => n !== 'all' && !ids.clips.includes(n));
    if (unknown.length)
      throw new Stop(`No animation ${unknown.join(', ')}. There are: ${ids.clips.join(', ')}`);
    mkdirSync(out, { recursive: true });
    const files = await page.evaluate(() => window.soldierKit.exportAll());
    for (const [name, data] of Object.entries(files)) savePng(join(out, `${name}.png`), data);
    console.log(`${Object.keys(files).length} files in ${out}`);

    // Stacked layers should match the soldier drawn whole; a gap means a layer is cut wrong.
    for (const pose of ids.poses.flatMap((p) => ids.armors.map((a) => `${p}_${a}`))) {
      const read = (kind) => PNG.sync.read(readFileSync(join(out, `${pose}_${kind}.png`)));
      const [stacked, whole] = [read('all'), read('whole')];
      let solid = 0;
      let gaps = 0;
      for (let i = 3; i < whole.data.length; i += 4) {
        if (whole.data[i] < 128) continue;
        solid++;
        if (stacked.data[i] < 128) gaps++;
      }
      console.log(`${pose}: ${gaps} of ${solid} px missing from the stacked layers`);
      if (gaps > solid * 0.005) process.exitCode = 1;
    }

    const looks = ids.clips
      .filter((id) => names.includes('all') || names.includes(id))
      .map((clip) => ({ clip }));
    if (v.actions)
      for (const pose of ids.poses) for (const action of ids.actions) looks.push({ pose, action });
    for (const look of looks) {
      const { files: images, info } = await page.evaluate(
        (l) => window.soldierKit.exportSheets(l),
        look,
      );
      for (const [name, data] of Object.entries(images)) savePng(join(out, `${name}.png`), data);
      writeFileSync(join(out, `${info.animation}.json`), `${JSON.stringify(info, null, 2)}\n`);
      console.log(JSON.stringify(info));
    }
  } finally {
    await tool.close();
  }
}
