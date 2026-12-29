import { expect, test } from 'vitest';
import {
  cancelled,
  former,
  live,
  onlyFormer,
  type Outcome,
  pullRequest,
  runJob,
  stepsOf,
  tested,
  uploaded,
  type World,
} from './stand-ins';

const site = 'https://histoire.vda.it';
const deploy = (id: string) => expect.stringMatching(`^npx wrangler versions deploy ${id}@100%`);
const smokeTests = `npm run test:smoke @ ${site}`;
const slow = { timeout: 60_000 };

test.each([
  ['goes online', former],
  ['stays online when nothing is new', tested],
])('the version tested in the pull request %s, and nothing is built', slow, (_, onlineBefore) => {
  const { result, online, commands, actions } = runJob(live, { online: onlineBefore });

  expect({ result, online }).toEqual({ result: 'success', online: tested });
  // At the end of a job this action fails when uv was never used, and the run would be red after a good switch.
  expect(actions).not.toContainEqual(expect.stringMatching(/setup-uv/));
  expect(commands.filter((command) => !/^(npm ci|npx playwright install)\b/.test(command))).toEqual([
    deploy(tested),
    smokeTests,
  ]);
});

test('a new build goes online only after everything that a pull request has to pass', slow, () => {
  const newestRelease = '1.3.0';
  const inPullRequest = runJob(pullRequest, { newestRelease });
  const { result, online, commands } = runJob(live, { newestRelease });

  expect(inPullRequest.commands).toContainEqual(expect.stringMatching(/^npm run test:e2e @ https:/));
  expect({ result, online }).toEqual({ result: 'success', online: uploaded });
  expect(commands).toEqual([...inPullRequest.commands, deploy(uploaded), smokeTests]);
});

// The page of the version before carries the same tree, so only the release tells the two apart.
test.each([
  ['before the run', '1.3.0'],
  ['between the decision and the build', '1.4.0'],
])('a new build of the same files stays online when a release came out %s', slow, (_, releaseInBuild) => {
  const { result, online, commands } = runJob(live, { online: tested, newestRelease: '1.3.0', releaseInBuild });

  expect(commands).toContainEqual(deploy(uploaded));
  expect({ result, online }).toEqual({ result: 'success', online: uploaded });
});

test('no new build goes online when one of its commands fails', slow, () => {
  const { commands } = runJob(live, { versions: onlyFormer });
  const beforeSwitch = commands.slice(0, commands.findIndex((command) => command.includes('versions deploy')));

  expect(beforeSwitch).toContain('uv run data/build.py');
  for (const command of beforeSwitch) {
    const run = runJob(live, { versions: onlyFormer, fails: command.replace('curl ', '') });
    expect({ command, result: run.result, online: run.online }).toEqual({ command, result: 'failure', online: former });
    expect(run.commands.at(-1)).toBe(command);
  }
});

test.each<[string, Outcome, Partial<World>]>([
  ['the smoke tests fail on the site', 'failure', { fails: smokeTests }],
  ['somebody cancels the run during the smoke tests', 'cancelled', { fails: smokeTests, exitCode: cancelled }],
  ['the switch reports an error', 'failure', { fails: 'versions deploy' }],
  ['somebody cancels the run during the switch', 'cancelled', { fails: 'versions deploy', exitCode: cancelled }],
])('the version before comes back when %s', slow, (_, expected, changes) => {
  const { result, online, commands } = runJob(live, changes);

  expect(commands).toContainEqual(deploy(tested));
  expect(commands.at(-1)).toMatch(new RegExp(`^npx wrangler rollback ${former}\\b`));
  expect({ result, online }).toEqual({ result: expected, online: former });
});

// The smoke tests alone would pass on the version before, which has the same files.
test('the version before comes back when the site never shows the new release', slow, () => {
  const { result, online, commands } = runJob(live, { online: tested, newestRelease: '1.3.0', late: 100_000 });

  expect(commands).toContainEqual(deploy(uploaded));
  expect(commands).not.toContain(smokeTests);
  expect({ result, online }).toEqual({ result: 'failure', online: tested });
});

// README.md tells the reader to trust this step when it is green.
test('the step that goes back is red when Cloudflare refuses every attempt', slow, () => {
  const { online, outcomes } = runJob(live, { fails: smokeTests, refusals: 100 });

  expect(online).toBe(tested);
  expect(outcomes['Go back to the version before']).toBe('failure');
});

test('only wrangler and the commands beside it get the key to Cloudflare', slow, () => {
  const { calls } = runJob(live, { versions: onlyFormer, fails: smokeTests });

  const withKey = calls.filter(({ key }) => key).map(({ command }) => command);
  expect(withKey).toContainEqual(expect.stringContaining('wrangler rollback'));
  expect(withKey).not.toContainEqual(expect.stringMatching(/^(npm|uv|npx (?!wrangler\b))/));
  expect(JSON.stringify(stepsOf(live).filter(({ uses }) => uses))).not.toContain('secrets.');
});

test('the workflow runs on main, one switch at a time, and may only read', () => {
  const { jobs, ...settings } = live;

  expect(settings).toEqual({
    name: expect.any(String),
    on: { push: { branches: ['main'] }, workflow_dispatch: null },
    permissions: { contents: 'read', actions: 'read' },
    // A group with a commit or a run in its name would let two switches run at once.
    concurrency: { group: expect.stringMatching(/^[\w-]+$/), 'cancel-in-progress': false },
  });
  expect(Object.values(jobs)).toEqual([
    expect.objectContaining({
      // A start by hand can name any branch or tag, and then takes the workflow from there.
      if: "github.ref == 'refs/heads/main'",
      // A run that hangs would hold up every later switch for six hours.
      'timeout-minutes': expect.any(Number),
    }),
  ]);
});

test('the actions are those of the pull request, and an old run that is started again takes the newest main', () => {
  const actions = (workflow: any) => stepsOf(workflow).filter(({ uses }) => uses);
  const [checkout, ...others] = actions(live).map(({ if: _, ...step }) => step);
  const [checkoutInPullRequest, ...othersInPullRequest] = actions(pullRequest);

  expect(checkout).toEqual({
    uses: checkoutInPullRequest!.uses,
    with: { ...checkoutInPullRequest!.with, ref: 'main' },
  });
  expect(others).toEqual(othersInPullRequest);
});
