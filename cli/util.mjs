import { writeFileSync } from 'node:fs';

/** Something the person can fix: shown without a stack. */
export class Stop extends Error {}

/** @param {string} path @param {string} dataUrl */
export function savePng(path, dataUrl) {
  writeFileSync(path, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
}
