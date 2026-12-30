/**
 * Writes src/flight/light.avif, the evening light of the ground seen from above, from the
 * work/light.png of encode.py.
 */
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));

await sharp(path('work/light.png'))
  .toColourspace('b-w')
  .avif({ quality: 50, effort: 6, chromaSubsampling: '4:2:0' })
  .toFile(path('../src/flight/light.avif'));
