export interface Heights {
  columns: number;
  rows: number;
  /** Row by row from the north-west; 0 is outside the region. */
  metres: Uint16Array;
}

/** Reads `heights.bin`; `data/heights.py` describes its content. */
export async function readHeights(file: Response): Promise<Heights> {
  const unpacked = file.body!.pipeThrough(new DecompressionStream('gzip'));
  const content = await new Response(unpacked).arrayBuffer();

  const header = new DataView(content);
  const columns = header.getUint16(0, true);
  const rows = header.getUint16(2, true);
  const cells = columns * rows;
  const insideLength = Math.ceil(cells / 8);
  if (content.byteLength !== 4 + insideLength + 2 * cells) {
    throw new Error('The file of heights is damaged.');
  }
  const inside = new Uint8Array(content, 4, insideLength);
  const low = new Uint8Array(content, 4 + insideLength, cells);
  const high = new Uint8Array(content, 4 + insideLength + cells, cells);

  const metres = new Uint16Array(cells);
  for (let cell = 0; cell < cells; cell++) {
    const left = cell % columns ? metres[cell - 1] : 0;
    const upper = cell >= columns ? metres[cell - columns] : 0;
    const upperLeft = cell % columns && cell >= columns ? metres[cell - columns - 1] : 0;
    const signed = low[cell] | (high[cell] << 8);
    const difference = signed & 1 ? -(signed + 1) / 2 : signed / 2;
    metres[cell] = left + upper - upperLeft + difference;
  }
  // Only now, because the cells inside are counted from the filled ones outside.
  for (let cell = 0; cell < cells; cell++) {
    if (!(inside[cell >> 3] & (0x80 >> (cell & 7)))) metres[cell] = 0;
  }
  return { columns, rows, metres };
}
