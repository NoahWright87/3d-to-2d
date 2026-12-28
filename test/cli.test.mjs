/** The command line tool, for real: needs Chrome. `npm run test:cli`. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';

const run = promisify(execFile);
const out = mkdtempSync(join(tmpdir(), '3d-to-2d-test-'));
after(() => rmSync(out, { recursive: true, force: true }));
const cli = (...args) => run(process.execPath, [resolve('cli/3d-to-2d.mjs'), ...args]);
const fails = (...args) =>
  cli(...args).then(
    () => assert.fail('should have failed'),
    (error) => error.stderr,
  );
const read = (...path) => PNG.sync.read(readFileSync(join(out, ...path)));
const json = (...path) => JSON.parse(readFileSync(join(out, ...path), 'utf8'));
const mannequin = 'public/models/quaternius/mannequin.glb';
const animations = 'public/models/quaternius/animations.glb';

/** Is anything drawn on a frame's outermost pixels? Then it was cut off. */
function cut(png, info) {
  for (const { start } of info.directions)
    for (let f = 0; f < info.frames; f++) {
      const x0 = ((start + f) % info.columns) * info.frameWidth;
      const y0 = Math.floor((start + f) / info.columns) * info.frameHeight;
      for (let y = 0; y < info.frameHeight; y++)
        for (let x = 0; x < info.frameWidth; x++) {
          const edge = !x || !y || x === info.frameWidth - 1 || y === info.frameHeight - 1;
          if (edge && png.data[((y0 + y) * png.width + x0 + x) * 4 + 3]) return true;
        }
    }
  return false;
}

// The first run builds the page; do that once, before the tests run side by side.
before(() => cli('inspect', 'library:mannequin'));

describe('3d-to-2d', { concurrency: 3 }, () => {
  it('inspects a file, with animations from another', async () => {
    const { stdout } = await cli('inspect', mannequin, '--animations', animations);
    const found = JSON.parse(stdout);
    assert.equal(found.clips.length, 42);
    assert.deepEqual(found.materials, ['M_Main', 'M_Joints']);
    assert.ok(found.size[1] > 1.7 && found.size[1] < 1.9);
  });

  for (const view of ['top', 'three-quarter', 'isometric', 'side'])
    it(`renders ${view}, whole and in the frame`, async () => {
      const args = ['--clips', 'Roll', '--view', view, '--directions', '4', '--fps', '6'];
      await cli('render', 'library:mannequin', ...args, '--out', join(out, view));
      const info = json(view, 'mannequin_Roll.json');
      const png = read(view, 'mannequin_Roll.png');
      assert.equal(png.width, info.columns * info.frameWidth);
      assert.equal(png.height, info.rows * info.frameHeight);
      assert.equal(info.directions.length, 4);
      assert.equal(info.directions[0].name, view === 'isometric' ? 'se' : 'e');
      assert.ok(!cut(png, info), 'cut off at the edge');
      if (view === 'side')
        assert.ok(info.anchor.y > info.frameHeight * 0.7, 'feet near the bottom');
    });

  it('makes a mask for materials that can be repainted', async () => {
    const args = [
      '--clips',
      'none',
      '--paint',
      'M_Main=primary',
      '--colors',
      'ff0000,00ff00,0000ff',
    ];
    await cli('render', 'library:mannequin', ...args, '--out', join(out, 'paint'));
    const files = readdirSync(join(out, 'paint')).sort();
    assert.deepEqual(
      files,
      ['.json', '.png', '_bare.png', '_mask.png'].map((f) => `mannequin${f}`).sort(),
    );
    const [color, mask] = [read('paint', 'mannequin.png'), read('paint', 'mannequin_mask.png')];
    const painted = mask.data.findIndex((v, i) => i % 4 === 0 && v === 255 && color.data[i] > 200);
    assert.ok(painted >= 0 && color.data[painted + 1] < 60, 'primary parts are red');
  });

  it('puts props together', async () => {
    await cli('props', 'examples/props.json', '--out', join(out, 'props'));
    const png = read('props', 'breakfast_table.png');
    assert.deepEqual([png.width, png.height], [64, 64]);
    assert.equal(png.data[(32 * 64 + 32) * 4 + 3], 255);
  });

  it('bakes soldiers', async () => {
    const args = ['--config', 'examples/soldier-bake.json', '--out', join(out, 'bake')];
    await cli('soldier', 'bake', ...args);
    const { sheets } = json('bake', 'pack.json');
    assert.deepEqual(Object.keys(sheets), ['wear_light', 'arms_light_smg']);
    assert.equal(
      sheets.arms_light_smg.muzzles['weapon.fire'].length,
      sheets.arms_light_smg.sets['weapon.fire'].length,
    );
    assert.ok(read('bake', 'wear_light.png').width > 0);
  });

  it('says what is wrong in words', async () => {
    const said = await Promise.all([
      fails('render', 'nothing.glb'),
      fails('render', 'library:mannequin', '--clips', 'Fly'),
      fails('render', 'library:kaykit-couch-pillows', '--directions', '5'),
      fails('render', mannequin, '--wat'),
    ]);
    assert.match(said[0], /^3d-to-2d: There is no file nothing\.glb/);
    assert.match(said[1], /^3d-to-2d: No animation "Fly"\. There are: /);
    assert.match(said[2], /^3d-to-2d: directions must be one of 1, 4, 8, 16/);
    assert.match(said[3], /^3d-to-2d: Unknown option '--wat'/);
  });
});
