import { expect, test } from 'vitest';
import { failed, former, onlyFormer, otherTree, prepare, start, tested, version, type World } from './stand-ins';

/** What the script answers, as `name=value` lines. */
function decide(changes: Partial<World> = {}) {
  prepare(changes);
  const { status, stdout, stderr } = start('node', ['scripts/go-live.ts'], {
    CLOUDFLARE_ACCOUNT_ID: 'account',
    CLOUDFLARE_API_TOKEN: 'key',
    GH_TOKEN: 'token',
  });
  return { status, stderr, answer: Object.fromEntries(stdout.split('\n').filter(Boolean).map((line) => line.split('='))) };
}

test('a version with an old release is built again', () => {
  const { answer } = decide({ newestRelease: '1.3.0' });

  expect(answer).toEqual({ answer: 'build', release: '1.3.0', before: former });
});

test.each([
  ['failed', { '71/attempts/1': 'success', '71/attempts/2': 'failure' }],
  ['is not finished', { '71/attempts/1': 'success', '71/attempts/2': null }],
  ['is no longer known to GitHub', {}],
])('main is built again when the run of its version %s', (_, runs) => {
  const { status, answer } = decide({ runs });

  expect(status).toBe(0);
  expect(answer).toEqual({ answer: 'build', release: '1.2.0', before: former });
});

test('of several versions with the files of main, the newest whose run passed is switched on', () => {
  const { answer } = decide({
    versions: [
      ...onlyFormer,
      version('55555555-5555-4555-8555-555555555555', '09:10', '70/attempts/1'),
      version(tested, '10:10', '71/attempts/2'),
      version(failed, '12:10', '71/attempts/1'),
      version('44444444-4444-4444-8444-444444444444', '12:20', '70/attempts/1', otherTree),
    ],
  });

  expect(answer).toEqual({ answer: 'switch', version: tested, release: '1.2.0', before: former });
});

// An answer in this case could bring back older names, or leave no way back.
test.each([
  ['the newest release', 'releases/latest'],
  ['the version online', 'deployments status'],
])('there is no answer when %s cannot be read', (_, fails) => {
  const { status, stderr, answer } = decide({ fails });

  expect(stderr).toContain('made to fail');
  expect(status).not.toBe(0);
  expect(answer).toEqual({});
});
