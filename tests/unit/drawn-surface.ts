import { buildGround } from '../../src/map/ground';
import { createSurface } from '../../src/map/surface';

/** Heights drawn as a map: a digit is so many times 1,000 m, and `.` is outside. */
export function surfaceOf(map: string[]) {
  const metres = Uint16Array.from(map.join('').replaceAll('.', '0'), (digit) => Number(digit) * 1000);
  const heights = { columns: map[0]!.length, rows: map.length, metres };
  return createSurface(heights, buildGround(heights, 1).walls);
}
