import { expect, test } from 'vitest';
import {
  former,
  laterTree,
  live,
  mergedPullRequest,
  onlyFormer,
  otherTree,
  type Outcome,
  prepare,
  runFailedAgain,
  runWorkflow,
  start,
  tested,
  tree,
  uploaded,
  version,
  type World,
} from './stand-ins';

const site = 'https://histoire.vda.it';
const smokeTests = `npm run test:smoke @ ${site}`;
const slow = { timeout: 60_000 };

const isSwitch = (command: string) => command.startsWith('npx wrangler versions deploy ');

// The run was started from an older commit, and a merge and a dataset release come while it runs.
const busy = { startedFrom: otherTree, mainLater: laterTree };

test('the version tested in the pull request goes online, is not built again, and is then tested on the site', slow, () => {
  const { result, online, calls, commands, onSite, errors } = runWorkflow(live, { ...busy, releaseInBuild: '1.3.0' });

  expect({ result, online }, errors).toEqual({ result: 'success', online: tested });
  expect(commands).not.toContainEqual(expect.stringMatching(/npm run (build|test:component)|versions upload/));
  // The tests compare the site with their data. Claude looks at what differs from the version before, whose files are
  // somewhere in the history of `main`.
  expect(new Set(onSite.map((had) => JSON.stringify(had)))).toEqual(
    new Set([
      { test: 'tests', online: tested, release: '1.2.0', files: tree, depth: '1', before: '' },
      { test: 'look', online: tested, release: '', files: tree, depth: '0', before: otherTree },
    ].map((had) => JSON.stringify(had))),
  );
  const [switched, smoke] = [isSwitch, (command: string) => command === smokeTests].map((is) => calls.find(({ command }) => is(command))!.second);
  expect(smoke! - switched!).toBeGreaterThanOrEqual(60);
});

// The page of the version before carries the same tree, so only the release tells the two apart.
test('without a tested version, main is built and checked again, with the release of the decision', slow, () => {
  const { result, online, commands, onSite, errors } = runWorkflow(live, { ...busy, online: tested, newestRelease: '1.3.0', releaseInBuild: '1.4.0' });

  expect({ result, online }, errors).toEqual({ result: 'success', online: uploaded });
  const before = commands.slice(0, commands.findIndex(isSwitch));
  for (const check of ['npm run check', 'npm test', 'uv run pytest', 'test:component', 'test:smoke']) expect(before).toContainEqual(expect.stringContaining(check));
  expect(onSite).toContainEqual(expect.objectContaining({ test: 'tests', online: uploaded, files: tree, release: '1.3.0' }));
});

// "Run workflow" can name any branch or tag, and then takes the workflow from there.
test('a start on another branch gets no key', () => {
  const { calls, online } = runWorkflow(live, { branch: 'other' });

  expect(calls.filter(({ key }) => key)).toEqual([]);
  expect(online).toBe(former);
});

test.each<[string, Partial<World>, Record<string, Outcome>]>([
  ['the data of a tested version cannot be made', { fails: 'uv run data/build.py' }, {}],
  ['the last check of a new build fails', { versions: onlyFormer, fails: `test:smoke @ ${mergedPullRequest.previewUrl}` }, {}],
  ['the time of the checks is up', { versions: onlyFormer }, { checks: 'cancelled' }],
])('nothing goes online when %s', slow, (_, changes, ended) => {
  const { result, online, commands } = runWorkflow(live, changes, ended);

  expect(result).not.toBe('success');
  expect(online).toBe(former);
  expect(commands).not.toContainEqual(expect.stringMatching(/versions deploy|rollback/));
});

test.each([
  ['the switch reports an error', 'versions deploy'],
  ['the smoke tests fail', smokeTests],
])('the version before comes back when %s', slow, (_, fails) => {
  const { result, online, commands, errors } = runWorkflow(live, { fails });

  expect(commands.some(isSwitch)).toBe(true);
  expect({ result, online }, errors).toEqual({ result: 'failure', online: former });
});

test('the job that goes back runs unless every job and every part after the switch passed', slow, () => {
  const levels = ['switch', 'e2e', 'look', 'tested'];
  /** The jobs after the first of `levels` that did not pass run or not by their own conditions. */
  const play = (job: string, ended: Outcome, changes: Partial<World> = {}) => {
    const passed = ['decision', 'data', ...levels.slice(0, levels.indexOf(job))].map((name) => [name, 'success']);
    const { jobs } = runWorkflow(live, changes, { ...Object.fromEntries(passed), checks: 'skipped', [job]: ended });
    return { look: jobs.look!.result, goBack: jobs['go-back']!.result };
  };

  expect(play('look', 'success')).toEqual({ look: 'success', goBack: 'skipped' });
  for (const job of levels) {
    // Without `cancelled`, the time of the job is up.
    for (const [ended, cancelled] of [['failure', false], ['cancelled', false], ['cancelled', true]] as const) {
      const look = { look: ended, tested: 'success' }[job] ?? 'skipped';
      expect({ job, cancelled, ...play(job, ended, { cancelled }) }).toEqual({ job, cancelled, look, goBack: 'success' });
    }
  }
  // GitHub can tell the workflow that a job with several parts passed although one of them never got a machine.
  for (const listed of ['cancelled', 'skipped'] as const) {
    expect(play('look', 'success', { listed: { e2e: listed } })).toEqual({ look: 'success', goBack: 'success' });
  }
  expect(play('look', 'success', { listsNone: true }).goBack).toBe('success');
  expect(play('look', 'failure', { listed: { look: 'success' } }).goBack).toBe('success');
});

// README.md tells the reader to trust this job when it is green.
test('the job that goes back is red when Cloudflare refuses every attempt', slow, () => {
  const { online, jobs } = runWorkflow(live, { fails: 'versions deploy', refusals: 100 });

  expect(online).toBe(tested);
  expect(jobs['go-back']!.result).toBe('failure');
});

// The version before passes most of these tests, and the run would be green with the wrong version online.
test('after a return, "Re-run failed jobs" tests nothing and stays red', slow, () => {
  for (const ended of [{ e2e: 'failure' }, { e2e: 'success', look: 'failure' }] as Record<string, Outcome>[]) {
    const first = runWorkflow(live, {}, ended);
    expect(first.online, first.errors).toBe(former);

    const { result, online, onSite } = runFailedAgain(live, first);
    expect({ result, online, onSite }).toEqual({ result: 'failure', online: former, onSite: [] });
  }
});

const newer = '88888888-8888-4888-8888-888888888888';
test.each([
  ['a newer version', newer, laterTree],
  ['the same version', tested, tree],
])('"Re-run failed jobs" does not touch %s that a later run has put online', slow, (_, onlineSince, main) => {
  const versions = [...mergedPullRequest.versions, version(newer, '11:10', '73/attempts/1', laterTree)];
  const first = runWorkflow(live, { versions, fails: smokeTests });
  expect(first.online, first.errors).toBe(former);

  const { result, online, commands } = runFailedAgain(live, first, { online: onlineSince, main });
  expect({ result, online }).toEqual({ result: 'failure', online: onlineSince });
  expect(commands).not.toContainEqual(expect.stringMatching(/versions deploy|rollback/));
});

/** Switches to a version that differs in its pages and its release, and waits for it as the workflow does. */
function waitAfterSwitch(oldAnswers: World['oldAnswers']) {
  prepare({ versions: [version(former, '08:10', '70/attempts/1', otherTree, '1.1.0'), version(tested, '10:10', '71/attempts/2')], oldAnswers });
  start('npx', ['wrangler', 'versions', 'deploy', `${tested}@100%`, '-y'], { CLOUDFLARE_API_TOKEN: 'key' });
  const now = () => Number(start('date', ['+%s'], {}).stdout);
  const switched = now();
  const { status, stdout, stderr } = start('bash', ['scripts/wait-for-site.sh', '60'], { RELEASE: '1.2.0' });
  return { status, stdout, stderr, seconds: now() - switched };
}

test('an old answer at any address starts the minute again', slow, () => {
  // Each comes before the minute after the last one is full. One that the wait does not ask for would end it early.
  const { status, stderr, seconds } = waitAfterSwitch([[40, '/it/'], [80, '/fr/noms-et-origines/'], [120, '/en/credits/'], [160, '/data/release.json']]);

  expect(status, stderr).toBe(0);
  expect(seconds).toBeGreaterThanOrEqual(220);
  expect(seconds).toBeLessThanOrEqual(235);
});

test('the wait fails when no minute is full after five minutes', slow, () => {
  const { status, stdout, seconds } = waitAfterSwitch([40, 80, 120, 160, 200, 240, 280].map((second) => [second]));

  expect(status).toBe(1);
  expect(stdout).toContain('::error::');
  expect(seconds).toBeGreaterThanOrEqual(300);
  expect(seconds).toBeLessThanOrEqual(315);
});
