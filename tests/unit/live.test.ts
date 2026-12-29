import { expect, test } from 'vitest';
import {
  cancelled,
  former,
  live,
  onlyFormer,
  otherTree,
  type Outcome,
  pullRequest,
  runWorkflow,
  stepsOf,
  tested,
  tree,
  uploaded,
  version,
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
  const { result, online, commands, actions } = runWorkflow(live, { online: onlineBefore });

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
  const inPullRequest = runWorkflow(pullRequest, { newestRelease });
  const { result, online, commands } = runWorkflow(live, { newestRelease });

  // There, several machines prepare themselves and share the browser tests.
  const preparation = /^(npm ci( --ignore-scripts)?|npx playwright install .*)$/;
  const whole = inPullRequest.commands.map((command) => command.replace(/ -- --shard=\S+/, ''));
  const checks = [...new Set(whole)].filter((command) => !preparation.test(command));
  expect(checks).toContainEqual(expect.stringMatching(/^npm run test:e2e @ https:/));
  expect({ result, online }).toEqual({ result: 'success', online: uploaded });
  expect(commands).toEqual([
    'npm ci',
    'npx playwright install --with-deps chromium webkit',
    ...checks,
    deploy(uploaded),
    smokeTests,
  ]);
});

// The page of the version before carries the same tree, so only the release tells the two apart.
test.each([
  ['before the run', '1.3.0'],
  ['between the decision and the build', '1.4.0'],
])('a new build of the same files stays online when a release came out %s', slow, (_, releaseInBuild) => {
  const { result, online, commands } = runWorkflow(live, { online: tested, newestRelease: '1.3.0', releaseInBuild });

  expect(commands).toContainEqual(deploy(uploaded));
  expect({ result, online }).toEqual({ result: 'success', online: uploaded });
});

test('no new build goes online when one of its commands fails', slow, () => {
  const { commands } = runWorkflow(live, { versions: onlyFormer });
  const beforeSwitch = commands.slice(0, commands.findIndex((command) => command.includes('versions deploy')));

  expect(beforeSwitch).toContain('uv run data/build.py');
  for (const command of beforeSwitch) {
    const run = runWorkflow(live, { versions: onlyFormer, fails: command.replace('curl ', '') });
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
  const { result, online, commands } = runWorkflow(live, changes);

  expect(commands).toContainEqual(deploy(tested));
  expect(commands.at(-1)).toMatch(new RegExp(`^npx wrangler rollback ${former}\\b`));
  expect({ result, online }).toEqual({ result: expected, online: former });
});

// The smoke tests alone would pass on the version before, which has the same files.
test('the version before comes back when the site never shows the new release', slow, () => {
  const { result, online, commands } = runWorkflow(live, { online: tested, newestRelease: '1.3.0', oldAnswers: Array(300).fill([0]) });

  expect(commands).toContainEqual(deploy(uploaded));
  expect(commands).not.toContain(smokeTests);
  expect({ result, online }).toEqual({ result: 'failure', online: tested });
});

/** How long the workflow waits after the switch, and what it asks the site for until then. */
function waitIn(calls: ReturnType<typeof runWorkflow>['calls']) {
  const switched = calls.findIndex(({ command }) => command.startsWith('npx wrangler versions deploy '));
  const after = calls.slice(switched);
  const start = after[0]!.second;
  const end = after.findIndex(({ command }) => command === smokeTests || command.startsWith('npx wrangler rollback '));
  const requests = after.slice(0, end).flatMap(({ second, command }) => {
    const address = /^curl .*https:\/\/histoire\.vda\.it([^\s?]*)/.exec(command)?.[1];
    return address ? [{ second: second - start, address }] : [];
  });
  return { seconds: after[end]!.second - start, requests };
}

// Differs from the new version in its pages and in its release, so that an old answer shows at every address.
const olderInAll = {
  versions: [version(former, '08:10', '70/attempts/1', otherTree, '1.1.0'), version(tested, '10:10', '71/attempts/2')],
  oldAnswers: [],
};

test('the smoke tests start after one minute in which every answer shows the new version', slow, () => {
  const { result, errors, calls } = runWorkflow(live, olderInAll);
  const { seconds, requests } = waitIn(calls);

  expect(result, errors).toBe('success');
  expect(seconds).toBeGreaterThanOrEqual(60);
  expect(seconds).toBeLessThanOrEqual(75);
  // A round is what comes without a longer pause.
  const rounds: string[][] = [];
  for (const [index, { second, address }] of requests.entries()) {
    if (index === 0 || second - requests[index - 1]!.second > 2) rounds.push([]);
    rounds.at(-1)!.push(address);
  }
  expect(rounds.length).toBeGreaterThanOrEqual(6);
  for (const addresses of rounds) {
    expect(addresses).toContain('/data/release.json');
    const pages = addresses.filter((address) => address.endsWith('/'));
    expect(new Set(pages).size).toBeGreaterThanOrEqual(2);
  }
});

test.each([
  ['just after the first new one', 5],
  ['late in the minute', 50],
])('an old answer %s starts the minute again', slow, (_, second) => {
  const { result, online, errors, calls } = runWorkflow(live, { ...olderInAll, oldAnswers: [[second]] });
  const { seconds } = waitIn(calls);

  expect(seconds, errors).toBeGreaterThanOrEqual(second + 60);
  expect(seconds).toBeLessThanOrEqual(second + 85);
  expect({ result, online }).toEqual({ result: 'success', online: tested });
});

// Five runs of the workflow.
test('an old answer at any address that the wait asks for starts the minute again', { timeout: 5 * slow.timeout }, () => {
  const { requests } = waitIn(runWorkflow(live, olderInAll).calls);
  const addresses = [...new Set(requests.map(({ address }) => address))];

  expect(addresses.length).toBeGreaterThanOrEqual(3);
  for (const address of addresses) {
    const { errors, calls } = runWorkflow(live, { ...olderInAll, oldAnswers: [[30, address]] });
    expect({ address, waitsOn: waitIn(calls).seconds >= 90 }, errors).toEqual({ address, waitsOn: true });
  }
});

// A version uploaded by hand can hold changes that no commit has, and its pages say so.
test('a page with the files of main and changes beside them is an old answer', slow, () => {
  const { errors, calls } = runWorkflow(live, {
    versions: [version(former, '08:10', '70/attempts/1', `${tree}-dirty`), version(tested, '10:10', '71/attempts/2')],
    // Two: the release, which both versions have, can be the one that a wait asks for first.
    oldAnswers: [[30], [30]],
  });

  expect(waitIn(calls).seconds, errors).toBeGreaterThanOrEqual(90);
});

test.each([
  ['any request', undefined],
  ['the request for the release', '/data/release.json'],
])('%s without an answer starts the minute again', slow, (_, address) => {
  const { result, online, errors, calls } = runWorkflow(live, { ...olderInAll, noAnswers: [[30, address]] });

  expect(waitIn(calls).seconds, errors).toBeGreaterThanOrEqual(90);
  expect({ result, online }).toEqual({ result: 'success', online: tested });
});

test('the version before comes back when no minute is full after five minutes', slow, () => {
  // Often enough that no minute before the last one is full either.
  const oldAnswers = [40, 80, 120, 160, 200, 240].map((second): [number] => [second]);
  const { result, online, errors, commands, calls, printed } = runWorkflow(live, { ...olderInAll, oldAnswers });
  const { seconds } = waitIn(calls);

  expect(commands, errors).not.toContain(smokeTests);
  expect(seconds).toBeGreaterThanOrEqual(300);
  expect(seconds).toBeLessThanOrEqual(315);
  expect(printed).toContain('::error::https://histoire.vda.it does not show the new version.');
  expect(commands.at(-1)).toMatch(new RegExp(`^npx wrangler rollback ${former}\\b`));
  expect({ result, online }).toEqual({ result: 'failure', online: former });
});

// README.md tells the reader to trust this step when it is green.
test('the step that goes back is red when Cloudflare refuses every attempt', slow, () => {
  const { online, outcomes } = runWorkflow(live, { fails: smokeTests, refusals: 100 });

  expect(online).toBe(tested);
  expect(outcomes['Go back to the version before']).toBe('failure');
});

test('only wrangler and the commands beside it get the key to Cloudflare', slow, () => {
  const { calls } = runWorkflow(live, { versions: onlyFormer, fails: smokeTests });

  const withKey = calls.filter(({ key }) => key).map(({ command }) => command);
  expect(withKey).toContainEqual(expect.stringContaining('wrangler rollback'));
  expect(withKey).not.toContainEqual(expect.stringMatching(/^(npm|uv|npx (?!wrangler\b))/));
  expect(JSON.stringify(stepsOf(live).filter(({ uses }) => uses))).not.toContain('secrets.');
});

test('the workflow runs on main, one switch at a time, and only the job without the key may write', () => {
  const { jobs, ...settings } = live;

  expect(settings).toEqual({
    name: expect.any(String),
    on: { push: { branches: ['main'] }, workflow_dispatch: null },
    permissions: { contents: 'read', actions: 'read' },
    // A group with a commit or a run in its name would let two switches run at once.
    concurrency: { group: expect.stringMatching(/^[\w-]+$/), 'cancel-in-progress': false },
  });
  const [first, second, ...others] = Object.values<any>(jobs);
  expect(others).toEqual([]);
  expect(first).toMatchObject({
    // A start by hand can name any branch or tag, and then takes the workflow from there.
    if: "github.ref == 'refs/heads/main'",
    // A run that hangs would hold up every later switch for six hours.
    'timeout-minutes': expect.any(Number),
  });
  expect(first).not.toHaveProperty('permissions');
  expect(second).toMatchObject({ 'timeout-minutes': expect.any(Number) });
  expect(second.permissions).toEqual({ contents: 'write', 'pull-requests': 'write' });
  // Neither the key to Cloudflare nor the code of installed packages beside the right to write.
  expect(JSON.stringify(second)).not.toMatch(/secrets\.|\b(npm|npx|uv) /);
  const { 'node-version': node } = first.steps[1].with;
  // Its cache holds packages, and without `npm ci` there may be none to save, which would turn the job red.
  expect(second.steps.filter(({ uses }: any) => uses)).toEqual([
    first.steps[0],
    { uses: first.steps[1].uses, with: { 'node-version': node } },
  ]);
});

test('the actions are those of the pull request, and an old run that is started again takes the newest main', () => {
  const inPullRequest = Object.values<any>(pullRequest.jobs)
    .flatMap(({ steps }) => steps)
    // One machine has nothing to hand over.
    .filter(({ uses }) => uses && !/^actions\/(upload|download)-artifact@/.test(uses));
  const isCheckout = ({ uses }: any) => uses.startsWith('actions/checkout@');
  const [checkout, ...others] = stepsOf(live)
    .filter(({ uses }) => uses)
    .map(({ if: _, ...step }) => step);

  const checkouts = new Set(inPullRequest.filter(isCheckout).map(({ uses }) => uses));
  expect([...checkouts]).toEqual([checkout!.uses]);
  expect(checkout!.with).toEqual({ 'persist-credentials': false, ref: 'main' });
  // Each in one version and with the same options on every machine, in any order.
  const different = new Set(inPullRequest.filter((step) => !isCheckout(step)).map((step) => JSON.stringify(step)));
  expect(others.map((step) => JSON.stringify(step)).sort()).toEqual([...different].sort());
});
