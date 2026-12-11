/**
 * Known-good fixture for the effectiveness lab.
 * The lab mutates a sandbox copy. This file is not edited in the working tree.
 */

export function add(left: number, right: number): number {
  return left + right;
}

/** Positive numbers are labeled. Zero and negative are not covered by the unit test on purpose. */
export function labelSign(value: number): string {
  if (value > 0) return 'positive';
  return 'non-positive';
}
