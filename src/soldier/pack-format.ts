/** The files a bake writes: `<sheet>.png`, full of color numbers, and one `pack.json`. */
/** The index the game reads next to the images. */
export interface PackIndex {
  sheets: Record<string, PackSheet>;
}
export interface PackSheet {
  /** Per color number: r, g, b, a, and how much of it is primary, secondary and tertiary paint. */
  palette: readonly (readonly number[])[];
  /** Place in the image (x, y, w, h), then where that goes: px right of and below the soldier. */
  frames: readonly (readonly number[])[];
  /** `layer.move` to frame numbers. */
  sets: Record<string, readonly number[]>;
  /** Where the muzzle is in each frame of a set with a gun in it: px ahead and to the right. */
  muzzles?: Record<string, readonly (readonly [number, number])[]>;
  /** Where a body part's joints are: px ahead and to the right of its middle. */
  joints?: Record<string, Record<string, readonly [number, number]>>;
}
/** The images hold color numbers as greys this far apart, to survive any rounding on the way. */
export const INDEX_STEP = 8;
