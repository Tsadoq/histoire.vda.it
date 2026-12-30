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
const run = (changes: Partial<World> = {}) => {
  const { jobs, ...others } = runWorkflow(live, { ...loss, ...changes });
  // Of the run, and of the job that opens the pull request.
  return { ...others, results: [others.result, jobs['ask-about-loss']?.result] };
};

/** The names in the only code block of a text. */
function namesIn(body: string) {
  const parts = body.split('```');
  expect(parts).toHaveLength(3);
  return parts[1]!.trim().split('\n');
}

/** `data/accepted-drops.txt` as the pull request leaves it. */
const acceptedOn = (branches: World['branches'], { head }: PullRequest) => branches[head.split(':')[1]!];

test('a large loss opens a pull request with the missing names, and nothing goes online', slow, () => {
  // As after an edit by hand, without a line break at the end.
  const main = '1.0.5\n1.1.0';
  const { pullRequests, branches, errors, results, ...site } = run({ branches: { main } });

  expect(missing).toHaveLength(65);
  expect(pullRequests, errors).toEqual([
    expect.objectContaining({ state: 'open', base: 'main', title: expect.stringMatching(/\b1\.3\.0\b.*\b65\b/) }),
  ]);
  // The owner decides by these numbers.
  expect(pullRequests[0]!.body).toMatch(/\b1\.3\.0 has 2303\b.*\b1\.2\.0 with 2365\b.*\b65\b/);
  expect(namesIn(pullRequests[0]!.body).sort()).toEqual([...missing].sort());
  expect(acceptedOn(branches, pullRequests[0]!)).toBe(`${main}\n1.3.0\n`);
  // Only a merge accepts the loss.
  expect(branches.main).toBe(main);
  expect(results[1]).toBe('success');
  expect(site.online).toBe(former);
  expect(site.commands).not.toContainEqual(expect.stringMatching(/wrangler (versions|rollback)/));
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
test('the same release opens no second pull request when the first was closed without a merge long ago', slow, () => {
  const first = run();
  expect(first.pullRequests, first.errors).toHaveLength(1);

  const pullRequests = [{ ...first.pullRequests[0]!, state: 'closed' as const }, ...others];
  const second = run({ branches: first.branches, pullRequests });

  expect(second.results[1], second.errors).toBe('success');
  // The run stays without a new pull request, so it says where the old one is.
  expect(second.printed).toContain('https://github.com/Tsadoq/histoire.vda.it/pull/1');
  expect(second.pullRequests).toEqual(pullRequests);
  expect(second.branches).toEqual(first.branches);
  expect(second.online).toBe(former);
});

// Taken for an empty list, such an answer would ask again.
test('the run is red and opens nothing when GitHub answers the question for earlier pull requests with an error', slow, () => {
  const first = run();
  expect(first.pullRequests, first.errors).toHaveLength(1);

  const pullRequests = [{ ...first.pullRequests[0]!, state: 'closed' as const }];
  const second = run({ branches: first.branches, pullRequests, brokenList: { text: '{"message":"Server Error","status":"502"}', exitCode: 1 } });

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

test('a release gets its own pull request beside one for the release before', slow, () => {
  const first = run({ branches: { main: '' } });
  expect(first.pullRequests, first.errors).toHaveLength(1);

  const { pullRequests, branches, errors } = run({ branches: first.branches, newestRelease: '1.4.0', pullRequests: first.pullRequests });

  expect(pullRequests, errors).toHaveLength(2);
  expect(acceptedOn(branches, pullRequests[1]!)).toBe('1.4.0\n');
});

test('a run that may not open the pull request is red, and a later one opens it', slow, () => {
  const refused = run({ mayOpen: false });
  expect(refused.errors).toContain('not permitted to create or approve pull requests');
  expect(refused.results).toEqual(['failure', 'failure']);

  const { pullRequests, branches, errors } = run({ branches: refused.branches });
  expect(pullRequests, errors).toHaveLength(1);
  expect(acceptedOn(branches, pullRequests[0]!)).toBe('1.0.5\n1.3.0\n');
});

test('no pull request is opened when the data step fails for another reason', slow, () => {
  const { results, pullRequests, branches } = run({ exitCode: 1 });

  expect(results).toEqual(['failure', 'skipped']);
  expect(pullRequests).toEqual([]);
  expect(Object.keys(branches)).toEqual(['main']);
});
