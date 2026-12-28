import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIBRARY, PACKS } from './library';

const ROOT = 'public/models';
/**
 * Licenses that let anyone pass the files on, which this public repo does. "Free to use in games"
 * is not enough: docs/ADDING-MODELS.md. Don't add to this list without reading the license.
 */
const MAY_BE_SHARED = ['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0'];

const files = readdirSync(ROOT, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) =>
    join(f.parentPath, f.name)
      .replaceAll('\\', '/')
      .slice(ROOT.length + 1),
  );
/** The most specific pack a file is in. */
const packOf = (file: string): string | undefined =>
  Object.keys(PACKS)
    .filter((p) => file.startsWith(`${p}/`))
    .sort((a, b) => b.length - a.length)[0];

describe('the models in this public repo', () => {
  it('all belong to a pack with a license that allows passing them on', () => {
    for (const file of files) expect(packOf(file), `${file} is in no pack`).toBeDefined();
    for (const [id, pack] of Object.entries(PACKS)) {
      expect(MAY_BE_SHARED, `${id}: ${pack.license}`).toContain(pack.license);
      expect(pack.url).toMatch(/^https:\/\//);
      expect(pack.by).toBeTruthy();
      const evidence = readFileSync(join(ROOT, pack.evidence), 'utf8');
      expect(evidence).toMatch(pack.license === 'CC0-1.0' ? /CC0/ : /Attribution/i);
    }
  });

  it('are complete: every file a model refers to is there', () => {
    for (const { file, animations = [] } of Object.values(LIBRARY))
      for (const path of [file, ...animations]) {
        expect(existsSync(join(ROOT, path)), path).toBe(true);
        const bytes = readFileSync(join(ROOT, path));
        const json = path.endsWith('.gltf')
          ? bytes.toString('utf8')
          : bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12));
        const { buffers = [], images = [] } = JSON.parse(json) as Record<
          string,
          { uri?: string }[]
        >;
        for (const { uri } of [...buffers, ...images])
          if (uri && !uri.startsWith('data:'))
            expect(files, `${path} needs ${uri}`).toContain(posix.join(dirname(path), uri));
      }
  });
});
