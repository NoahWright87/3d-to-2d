/**
 * `window.convert3d`: the converter for scripts. The command line tool uses it (`index.html?api`
 * opens the page without its controls), and so can anything that drives a browser.
 */
import { LIBRARY, modelUrl } from '../library/library';
import { renderProps, type PropRecipes } from '../props/props';
import type { Converter } from './converter';
import { type Inspection } from './converter';
import type { Source } from './load';
import { filesOf, makeSheet } from './make';
import type { Settings } from './settings';
import type { SheetInfo } from './sheet';

export interface ConvertApi {
  /** Files by name and URL, or `library:<id>`. */
  load(what: Source[] | string): Promise<Inspection>;
  addAnimations(files: Source[]): Promise<Inspection>;
  /** PNGs as data URLs, by file name, and how to read the sheet. */
  convert(settings: Partial<Settings>): Promise<{ files: Record<string, string>; info: SheetInfo }>;
  props(recipes: PropRecipes, files: Source[]): Promise<Record<string, string>>;
}
declare global {
  interface Window {
    convert3d?: ConvertApi;
  }
}

export const librarySource = (file: string): Source => ({ name: file, url: modelUrl(file) });

export async function loadFromLibrary(converter: Converter, id: string): Promise<Inspection> {
  const model = LIBRARY[id];
  if (!model)
    throw new Error(
      `No model "${id}" in the library. There are: ${Object.keys(LIBRARY).join(', ')}`,
    );
  const found = await converter.load([librarySource(model.file)]);
  return model.animations ? converter.addAnimations(model.animations.map(librarySource)) : found;
}

export function apiFor(converter: Converter): ConvertApi {
  return {
    load: (what) =>
      typeof what === 'string'
        ? loadFromLibrary(converter, what.replace(/^library:/, ''))
        : converter.load(what),
    addAnimations: (files) => converter.addAnimations(files),
    convert: async (settings) => {
      const sheet = (await makeSheet(converter, settings))!;
      const files = Object.entries(filesOf(sheet)).map(([name, c]) => [
        name,
        c.toDataURL('image/png'),
      ]);
      return { files: Object.fromEntries(files) as Record<string, string>, info: sheet.info };
    },
    props: (recipes, files) =>
      renderProps(recipes, (model) => files.find((f) => f.name === model) ?? librarySource(model)),
  };
}
