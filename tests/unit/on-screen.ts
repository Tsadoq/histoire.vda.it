/** Where a point of the map lands on a screen of this size, in pixels, and how deep; `matrix` as `matrixOf` gives it. */
export function onScreen(matrix: ArrayLike<number>, width: number, height: number, point: readonly [x: number, y: number, z: number]) {
  const [x, y, z, w] = [0, 1, 2, 3].map((row) =>
    [...point, 1].reduce((sum, value, column) => sum + matrix[column * 4 + row]! * value, 0),
  ) as [number, number, number, number];
  return { x: ((x / w + 1) / 2) * width, y: ((1 - y / w) / 2) * height, depth: z / w };
}
