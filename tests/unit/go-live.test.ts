import { expect, test } from 'vitest';
import { failed, former, mergedPullRequest, onlyFormer, otherTree, prepare, start, tested, tree, version, type World } from './stand-ins';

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

test('main is built again when GitHub no longer knows the run of its version', () => {
  const { status, answer } = decide({ runs: {} });

  expect(status).toBe(0);
  expect(answer).toEqual({ answer: 'build', release: '1.2.0', before: former, tree_before: otherTree });
});

test('of several versions with the files of main and the newest release, the newest whose run passed is switched on', () => {
  const { answer } = decide({
    versions: [
      ...onlyFormer,
      version('55555555-5555-4555-8555-555555555555', '09:10', '70/attempts/1'),
      version(tested, '10:10', '71/attempts/2'),
      version(failed, '12:10', '71/attempts/1'),
      version('44444444-4444-4444-8444-444444444444', '12:20', '70/attempts/1', otherTree),
      version('66666666-6666-4666-8666-666666666666', '12:30', '70/attempts/1', tree, '1.1.0'),
    ],
  });

  expect(answer).toEqual({ answer: 'switch', version: tested, release: '1.2.0', before: former, tree_before: otherTree });
});

// Cloudflare lists only the last ten versions.
test('the files of the version online are known when ten newer versions are stored', () => {
  const newer = Array.from({ length: 10 }, (_, index) => version(`${index}`.repeat(8), `12:1${index}`, '70/attempts/1', otherTree));
  const { status, stderr, answer } = decide({ versions: [...mergedPullRequest.versions, ...newer] });

  expect(status, stderr).toBe(0);
  expect(answer).toMatchObject({ before: former, tree_before: otherTree });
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
