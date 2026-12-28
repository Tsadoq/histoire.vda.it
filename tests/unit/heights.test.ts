import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { readHeights } from '../../src/map/heights';

// `data/tests/test_heights.py` packs the same heights into the same bytes.
const content = Buffer.from(
  [
    '05000200', // columns, rows
    'eec0', // inside the region
    '02560100ea9e69001dd5', // low bytes
    '000200001c0f02000d1c', // high bytes
  ].join(''),
  'hex',
);
const whole = gzipSync(content);

const read = (file: Uint8Array<ArrayBuffer>) => readHeights(new Response(file));

test('each height is worked out from its neighbours', async () => {
  expect(await read(whole)).toEqual({
    columns: 5,
    rows: 2,
    metres: Uint16Array.of(1, 300, 299, 0, 4000, 2000, 1990, 0, 310, 320),
  });
});

test('a file cut in half is an error', async () => {
  await expect(read(whole.subarray(0, whole.length / 2))).rejects.toThrow();
});

test('a file that unpacks but has a byte too few or too many is an error', async () => {
  await expect(read(gzipSync(content.subarray(0, -1)))).rejects.toThrow();
  await expect(read(gzipSync(Buffer.concat([content, Buffer.of(0)])))).rejects.toThrow();
});
