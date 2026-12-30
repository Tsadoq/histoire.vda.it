import { expect, test } from 'vitest';
import { jobsOf, live, night, pullRequest, runWorkflow } from './stand-ins';

const workflows: [string, any][] = [
  ['before a merge', pullRequest],
  ['on the live site', live],
  ['at night', night],
];

test.each([
  ['before a merge', 'npm run test:component', pullRequest],
  ['on the live site', 'npm run test:e2e', live],
  ['at night', 'npm run test:component:swapped', night],
])('%s, "%s" runs once and whole', { timeout: 60_000 }, (_, command, workflow) => {
  const { commands } = runWorkflow(workflow, {});

  expect(commands.filter((one) => /test:(component|e2e)/.test(one)).map((one) => one.replace(/ @ .*/, ''))).toEqual([command]);
});

test.each(workflows)('%s, each key and each right is only in the jobs that need it', (_, workflow) => {
  for (const { name, job, rights } of jobsOf(workflow)) {
    if (job.uses) continue;
    const text = JSON.stringify(job.steps);
    const hasKey = /\bsecrets\b/.test(text);
    const looks = text.includes('scripts/inspect.ts');
    const asks = text.includes('scripts/large-loss.ts');
    const { contents, actions, ...others } = rights;

    // To sign in to Claude, and to open the pull request about lost names.
    expect({ name, contents, ...others }).toEqual({
      name,
      contents: ['test', 'tested'].includes(name) ? undefined : asks ? 'write' : 'read',
      ...(looks && { 'id-token': 'write' }),
      ...(asks && { 'pull-requests': 'write' }),
    });
    expect(['read', undefined]).toContain(actions);
    // The code of the packages would run beside the key or the right, as install scripts or in the browser tests.
    if (hasKey || looks) expect(text, name).not.toMatch(/npm (ci|i|install)\b(?! --ignore-scripts)|test:(component|e2e)/);
    if (hasKey) expect({ name, looks, asks }).toEqual({ name, looks: false, asks: false });
    if (asks) expect(text).not.toMatch(/\b(npm|npx|uv) /);

    // Foreign actions and the settings of a whole job get no secret.
    expect(JSON.stringify({ ...job, steps: job.steps.filter(({ uses }) => uses) })).not.toContain('secrets');
    for (const { uses, with: options } of job.steps.filter(({ uses }) => uses)) {
      expect(uses).toMatch(/@[0-9a-f]{40}$/);
      if (uses!.startsWith('actions/checkout@')) expect(options).toMatchObject({ 'persist-credentials': false });
    }
    // One that hangs would hold up the others for six hours.
    expect(job, name).toHaveProperty('timeout-minutes', expect.any(Number));
  }
});

test('each workflow starts when it should, and one switch waits for the other', () => {
  // Not `pull_request_target`, which gives the secrets to forks.
  expect(pullRequest.on).toBe('pull_request');
  // One group for all would let a pull request stop the checks of another.
  expect(pullRequest.concurrency.group).toMatch(/\{\{ github\.(ref|head_ref|event)\b/);

  expect(live.on).toEqual({ push: { branches: ['main'] }, workflow_dispatch: null });
  // A group with a commit or a run in its name would let two switches run at once.
  expect(live.concurrency).toEqual({ group: expect.stringMatching(/^[\w-]+$/), 'cancel-in-progress': false });

  // Once a night.
  expect(night.on).toEqual({ schedule: [{ cron: expect.stringMatching(/^\d+ [0-5] \* \* \*$/) }], workflow_dispatch: null });
});
