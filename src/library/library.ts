/**
 * The models that come with the tool. This repo is public, so everything in public/models must be
 * free to pass on: see docs/ADDING-MODELS.md before adding any. A test checks that every file there
 * belongs to a pack listed here.
 */
import data from './library.json';

export interface LibraryModel {
  label: string;
  group: string;
  /** Under public/models. */
  file: string;
  animations?: string[];
}
export interface Pack {
  work: string;
  by: string;
  license: string;
  url: string;
  /** The license file that came with it, under public/models. */
  evidence: string;
  changes?: string;
}

export const LIBRARY: Record<string, LibraryModel> = data.models;
export const PACKS: Record<string, Pack> = data.packs;
export const LIBRARY_CREDITS: readonly Pack[] = Object.values(PACKS);

export const modelUrl = (file: string): string =>
  `${import.meta.env.BASE_URL}models/${file.split('/').map(encodeURIComponent).join('/')}`;
