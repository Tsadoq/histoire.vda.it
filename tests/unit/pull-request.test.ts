import { expect, test } from 'vitest';
import { mergedPullRequest, type Outcome, pullRequest, runWorkflow, tree, type World } from './stand-ins';

const address = mergedPullRequest.previewUrl;
// Running a workflow takes a busy computer more than the 5 seconds that a test has.
const slow = { timeout: 60_000 };

const componentTests = expect.stringContaining('test:component');
const upload = expect.stringContaining('versions upload');

// GitHub lets a pull request merge when the check that `main` requires was skipped.
test('the check that main requires is red unless every job and every machine passed', slow, () => {
  const { test: required, ...others } = pullRequest.jobs;
  // Each would give the check another name.
  expect({ name: 'test', ...required }).toMatchObject({ name: 'test' });
  expect(required).not.toHaveProperty('strategy');
  expect(required).not.toHaveProperty('uses');

  const passed = Object.fromEntries(Object.keys(others).map((name) => [name, 'success' as Outcome]));
  const check = (changes: Partial<World>, ended = {}) => runWorkflow(pullRequest, changes, { ...passed, ...ended }).jobs.test!.result;
  expect(check({})).toBe('success');

  for (const job of Object.keys(others)) {
    for (const ended of ['failure', 'cancelled', 'skipped']) expect({ job, ended, check: check({}, { [job]: ended }) }).toEqual({ job, ended, check: 'failure' });
  }
  // The list can lack what never started.
  expect(check({ listed: { checks: 'success' } }, { checks: 'failure' })).toBe('failure');
  // GitHub can tell the workflow that a job with several machines passed although one of them did not.
  expect(check({ listed: { checks: 'cancelled' } })).toBe('failure');
  expect(check({ listsNone: true })).toBe('failure');
  expect(check({ fails: 'gh api' })).toBe('failure');
});

test('the build that passed the browser tests is uploaded and passes the smoke tests at its own address', slow, () => {
  const { result, errors, calls, commands, testedReleases, testedBuilds, uploadedBuild } = runWorkflow(pullRequest, {
    change: ({ touch }) => ['README.md', 'src/map/terrain.ts'].forEach(touch),
    laterRelease: '1.3.0',
  });

  expect(result, errors).toBe('success');
  expect(testedBuilds).toContain(uploadedBuild);
  expect(new Set(testedReleases)).toEqual(new Set(['1.2.0']));
  // By these three "Live site" finds it.
  expect(commands).toContain(`npx wrangler versions upload --tag ${tree} --message 1.2.0 72/attempts/2`);
  // Without these three options curl stops at the first 404 of a new address.
  expect(calls.find(({ command }) => command.startsWith('curl '))?.command.split(' ')).toEqual(
    expect.arrayContaining(['--fail', '--retry', '--retry-all-errors', `${address}/it/`]),
  );
  // The end-to-end tests and the look come after the merge.
  expect(commands.filter((command) => / @ |inspect/.test(command))).toEqual([`npm run test:smoke @ ${address}`]);
});

// Of the browser tests the last part, because the first one hands over the build.
test.each(['npm run check', 'npm test', 'uv run pytest', 'test:component:quick -- --shard=4/4'])('nothing is uploaded when "%s" fails', slow, (fails) => {
  const { jobs, commands } = runWorkflow(pullRequest, { fails });

  expect(jobs.test!.result).toBe('failure');
  expect(commands).not.toContainEqual(upload);
});

test('a pull request that changes only Markdown files needs no browser tests, and has its version for the switch after the merge', slow, () => {
  const { jobs, commands, errors } = runWorkflow(pullRequest, { change: ({ touch }) => ['README.md', 'pictures/README.md'].forEach(touch) });

  expect(jobs.test!.result, errors).toBe('success');
  expect(commands).not.toContainEqual(componentTests);
  expect(commands).toContain(`npm run test:smoke @ ${address}`);
});

// Without an address in SITE_URL the smoke tests would pass on a local build.
test.each<[string, Partial<World>]>([
  ['gives no address', { previewUrl: '' }],
  ['reports an error', { fails: 'versions upload' }],
])('an upload that %s stops the pull request', slow, (_, changes) => {
  const { jobs, commands } = runWorkflow(pullRequest, changes);

  expect(jobs.test!.result).toBe('failure');
  expect(commands.at(-1)).toEqual(upload);
});
