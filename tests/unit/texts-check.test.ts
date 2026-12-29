import { execFile } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
let copy: string;

beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), 'texts-check-'));
  for (const name of ['src', 'package.json', 'tsconfig.json', 'astro.config.ts']) {
    cpSync(join(root, name), join(copy, name), { recursive: true });
  }
  // Vite writes its cache to `node_modules/.vite`; a link to the whole folder
  // would share that cache with a check that runs in the repository.
  mkdirSync(join(copy, 'node_modules'));
  for (const name of readdirSync(join(root, 'node_modules'))) {
    if (name.startsWith('.vite')) continue;
    symlinkSync(join(root, 'node_modules', name), join(copy, 'node_modules', name));
  }
});

afterEach(() => rmSync(copy, { recursive: true, force: true }));

function check() {
  return new Promise<{ failed: boolean; output: string }>((resolve) => {
    execFile('npm', ['run', 'check'], { cwd: copy }, (error, stdout, stderr) =>
      resolve({ failed: error !== null, output: stdout + stderr }),
    );
  });
}

test.each([
  ['fr', 'themes', 'animal'],
  ['it', 'notFound', 'title'],
  ['en', 'noPoint', 'too_large'],
])('the type check names a text missing in %s: %s.%s', { timeout: 60_000 }, async (language, section, key) => {
  const file = join(copy, 'src/texts', `${language}.json`);
  const texts = JSON.parse(readFileSync(file, 'utf8'));
  expect(texts[section]).toHaveProperty(key);
  delete texts[section][key];
  writeFileSync(file, JSON.stringify(texts));

  const { failed, output } = await check();

  expect(failed).toBe(true);
  // TypeScript keeps the quotes of a JSON key: Property '"animal"' is missing in type …
  expect(output).toMatch(new RegExp(`Property '"?${key}"?' is missing`));
});
