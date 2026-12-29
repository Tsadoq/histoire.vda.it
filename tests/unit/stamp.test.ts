import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { treeOf } from '../../src/stamp';

// In a git hook they lead every git command, also one in another folder, to the repository of the hook.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'stamp-'));
});

afterEach(() => rmSync(folder, { recursive: true }));

const write = (name: string, text: string) => writeFileSync(join(folder, name), text);

test.each([
  ['a changed file', 'page.txt'],
  ['a new file', 'new.txt'],
])('a build with %s that is not committed never passes for the commit', (_, name) => {
  const git = (...options: string[]) =>
    execFileSync('git', options, {
      cwd: folder,
      encoding: 'utf8',
      // Without the personal settings, such as signed commits.
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();
  git('init', '--quiet');
  write('page.txt', 'first');
  write('.gitignore', 'dist\n');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '--quiet', '-m', 'Test');
  const tree = git('rev-parse', 'HEAD^{tree}');
  // As after a build, whose folder is ignored.
  write('dist', 'built');
  expect(treeOf(folder)).toBe(tree);

  write(name, 'changed');

  expect(treeOf(folder)).toBe(`${tree}-dirty`);
});

test('a build outside git says that its tree is unknown', () => {
  expect(treeOf(folder)).toBe('unknown');
});
