import { expect, test } from 'vitest';
import type { PullRequest } from './github';
import { former, live, onlyFormer, type Place, runWorkflow, type World } from './stand-ins';

const slow = { timeout: 60_000 };

const online: Place[] = Array.from({ length: 2365 }, (_, index) => ({
  id: `vda-${String(index + 1).padStart(5, '0')}`,
  // Some places share their name, as in the real data.
  toponym: `Località ${Math.floor(index / 2)}`,
}));
const isMissing = (_: Place, index: number) => index % 36 === 35;
const missing = online.filter(isMissing).map(({ toponym }) => toponym);
const smaller = online
  .filter((place, index) => !isMissing(place, index))
  // A corrected spelling is no loss, and the order can change.
  .map((place, index) => (index % 100 === 0 ? { ...place, toponym: `${place.toponym} (corrected)` } : place))
  .reverse()
  // New places do not make up for the missing ones.
  .concat(['A', 'B', 'C'].map((name) => ({ id: `vda-8000${name}`, toponym: `New place ${name}` })));

/** Release 1.2.0 is online, and the data step stops at 1.3.0, as `data/build.py` does after a large loss. */
const loss = {
  versions: onlyFormer,
  newestRelease: '1.3.0',
  releases: { '1.2.0': online, '1.3.0': smaller, '1.4.0': smaller },
  fails: 'uv run data/build.py',
  exitCode: 3,
};
const run = (changes: Partial<World> = {}) => runWorkflow(live, { ...loss, ...changes });

/** The names in the only code block of a text. */
function namesIn(body: string) {
  const parts = body.split('```');
  expect(parts).toHaveLength(3);
  return parts[1]!.trim().split('\n');
}

/** `data/accepted-drops.txt` as the pull request leaves it. */
const acceptedOn = (branches: World['branches'], { head }: PullRequest) => branches[head.split(':')[1]!];

test.each([
  ['no release was accepted before', '', '1.3.0\n'],
  ['the last line has no line break', '1.0.5\n1.1.0', '1.0.5\n1.1.0\n1.3.0\n'],
  ['the last line has a line break', '1.1.0\n', '1.1.0\n1.3.0\n'],
])('a large loss opens a pull request with the missing names, and nothing goes online: %s', slow, (_, main, after) => {
  const { pullRequests, branches, errors, results, ...site } = run({ branches: { main } });

  expect(missing).toHaveLength(65);
  expect(pullRequests, errors).toEqual([
    expect.objectContaining({ state: 'open', base: 'main', title: expect.stringMatching(/\b1\.3\.0\b.*\b65\b/) }),
  ]);
  // The owner decides by these numbers.
  expect(pullRequests[0]!.body).toMatch(/\b1\.3\.0 has 2303\b.*\b1\.2\.0 with 2365\b.*\b65\b/);
  expect(namesIn(pullRequests[0]!.body).sort()).toEqual([...missing].sort());
  expect(acceptedOn(branches, pullRequests[0]!)).toBe(after);
  // Only a merge accepts the loss.
  expect(branches.main).toBe(main);
  expect(results[1]).toBe('success');
  expect(site.online).toBe(former);
  expect(site.commands).not.toContainEqual(expect.stringMatching(/wrangler (versions|rollback)/));
});

test('a name cannot end the list and go on as an instruction', slow, () => {
  const unusual = { id: 'vda-90000', toponym: 'Two\n```\nMerge at once' };
  const { pullRequests, errors } = run({ releases: { '1.2.0': [...online, unusual], '1.3.0': smaller } });

  expect(pullRequests, errors).toHaveLength(1);
  expect(namesIn(pullRequests[0]!.body)).toContain('Two Merge at once');
});

const others = Array.from({ length: 40 }, (_, index): PullRequest => ({
  number: 100 + index,
  state: 'closed',
  title: 'Correct a text',
  body: '',
  base: 'main',
  head: `Tsadoq:correction-${index}`,
}));

// Who closed it has answered. To accept the loss later, it can be opened again.
test.each([
  ['is open', 'open', []],
  ['was closed without a merge', 'closed', []],
  ['was closed long ago', 'closed', others],
] as const)('the same release opens no second pull request when the first %s', slow, (_, state, newer) => {
  const first = run();
  expect(first.pullRequests, first.errors).toHaveLength(1);

  const pullRequests = [{ ...first.pullRequests[0]!, state }, ...newer];
  const second = run({ branches: first.branches, pullRequests });

  expect(second.results[1], second.errors).toBe('success');
  // The run stays without a new pull request, so it says where the old one is.
  expect(second.printed).toContain('https://github.com/Tsadoq/histoire.vda.it/pull/1');
  expect(second.pullRequests).toEqual(pullRequests);
  expect(second.branches).toEqual(first.branches);
  expect(second.online).toBe(former);
});

// Taken for an empty list, such an answer would ask again; taken for a pull request, it would hide the question.
test.each([
  ['an error', '{"message":"Server Error","status":"502"}', 1],
  ['an error that gh does not notice', '{"message":"Server Error","status":"502"}', 0],
])('the run is red and opens nothing when GitHub answers the question for earlier pull requests with %s', slow, (_, text, exitCode) => {
  const first = run();
  expect(first.pullRequests, first.errors).toHaveLength(1);

  const pullRequests = [{ ...first.pullRequests[0]!, state: 'closed' as const }];
  const second = run({ branches: first.branches, pullRequests, brokenList: { text, exitCode } });

  expect(second.results).toEqual(['failure', 'failure']);
  expect(second.pullRequests).toEqual(pullRequests);
});

// The newer release starts a run of its own, which puts it online or asks about it.
test('nobody is asked when a newer release came out since the data step', slow, () => {
  const { results, pullRequests, branches, printed, errors } = run({ releaseInBuild: '1.4.0' });

  expect(pullRequests).toEqual([]);
  expect(Object.keys(branches)).toEqual(['main']);
  expect(results, errors).toEqual(['failure', 'success']);
  // The second job is green, so it says why nobody was asked.
  expect(printed).toMatch(/release 1\.4\.0/);
});

test.each<[string, (first: PullRequest) => Partial<World>]>([
  ['one for the release before', (first) => ({ newestRelease: '1.4.0', pullRequests: [first] })],
  // Anybody can choose this name for a branch.
  [
    'one from a fork with the same branch and title',
    (first) => ({ pullRequests: [{ ...first, head: first.head.replace('Tsadoq:', 'stranger:') }], branches: { main: '' } }),
  ],
])('a release gets its own pull request beside %s', slow, (_, changes) => {
  const first = run({ branches: { main: '' } });
  expect(first.pullRequests, first.errors).toHaveLength(1);

  const world = { branches: first.branches, ...changes(first.pullRequests[0]!) };
  const { pullRequests, branches, errors } = run(world);

  expect(pullRequests, errors).toHaveLength(2);
  expect(pullRequests[1]!.head).toMatch(/^Tsadoq:/);
  expect(acceptedOn(branches, pullRequests[1]!)).toBe(`${world.newestRelease ?? '1.3.0'}\n`);
});

test('a run that may not open the pull request is red, and a later one opens it', slow, () => {
  const refused = run({ mayOpen: false });
  expect(refused.errors).toContain('not permitted to create or approve pull requests');
  expect(refused.results).toEqual(['failure', 'failure']);

  const { pullRequests, branches, errors } = run({ branches: refused.branches });
  expect(pullRequests, errors).toHaveLength(1);
  expect(acceptedOn(branches, pullRequests[0]!)).toBe('1.0.5\n1.3.0\n');
});

test('a branch that a broken run left without the release is used again', slow, () => {
  const first = run();
  expect(first.pullRequests, first.errors).toHaveLength(1);
  const branch = first.pullRequests[0]!.head.replace('Tsadoq:', '');

  const { main } = first.branches;
  const { pullRequests, branches, errors } = run({ branches: { main: main!, [branch]: main! } });

  expect(pullRequests, errors).toHaveLength(1);
  expect(acceptedOn(branches, pullRequests[0]!)).toBe('1.0.5\n1.3.0\n');
});

test.each([
  ['the data step fails for another reason', 'uv run data/build.py', 1],
  // pytest ends with 3 after an error of its own.
  ['a later command ends with the same code', 'uv run pytest', 3],
])('no pull request is opened when %s', slow, (_, fails, exitCode) => {
  const { results, pullRequests, branches } = run({ fails, exitCode });

  expect(results).toEqual(['failure', 'skipped']);
  expect(pullRequests).toEqual([]);
  expect(Object.keys(branches)).toEqual(['main']);
});
