import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';
import { mergedPullRequest, type Outcome, pullRequest, runWorkflow, tree, type World } from './stand-ins';

const address = mergedPullRequest.previewUrl;
// Running a workflow takes a busy computer more than the 5 seconds that a test has.
const slow = { timeout: 60_000 };
const verySlow = { timeout: 5 * slow.timeout };

const jobs = Object.entries<any>(pullRequest.jobs);
const text = (part: unknown) => JSON.stringify(part);
const isBrowserTest = (command: string) => /test:(component|e2e)\b/.test(command);
/** The workflow with two machines, the first and the last, for each job that has more: a third of the time. */
const small = structuredClone(pullRequest);
for (const { strategy } of Object.values<any>(small.jobs)) {
  for (const [name, values] of Object.entries<any>(strategy?.matrix ?? {})) {
    if (values.length > 2) strategy.matrix[name] = [values[0], values.at(-1)];
  }
}
const rightsOf = (job: any) => job.permissions ?? pullRequest.permissions;

/** The browser tests that a command would run, as Playwright itself lists them. */
async function testsOf(command: string) {
  const { SITE_URL: _, ...env } = process.env;
  const list = `${command}${command.includes(' -- ') ? '' : ' --'} --list`;
  const { stdout } = await promisify(exec)(list, {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    env,
    maxBuffer: 50_000_000,
  });
  // Without the line numbers: several lists at once on an empty compile cache can show those of the compiled code.
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('  ['))
    .map((line) => line.replace(/\.ts:\d+:\d+/, '.ts'));
}

test.each(['component', 'e2e'])('the machines together run each %s test once', verySlow, async (folder) => {
  const { commands } = runWorkflow(pullRequest);
  const parts = commands
    .map((command) => command.replace(/ @ .*/, ''))
    .filter((command) => command.startsWith(`npm run test:${folder}`));

  expect(parts).not.toEqual([]);
  const [all, ...split] = await Promise.all([`npm run test:${folder}`, ...parts].map(testsOf));
  expect(all!.length).toBeGreaterThan(0);
  expect(split.flat().sort()).toEqual(all!.sort());
  for (const part of split) expect(part.length).toBeGreaterThan(0);
});

// GitHub lets a pull request merge when the check that `main` requires was skipped.
test('the check that main requires is red when another job does not succeed', verySlow, () => {
  const { name = 'test', strategy } = pullRequest.jobs.test;
  // Either would give the check another name.
  expect({ name, strategy }).toEqual({ name: 'test', strategy: undefined });

  // Otherwise every line below would hold for a check that is always red.
  const { jobs: allPassed, errors } = runWorkflow(small);
  expect(allPassed.test!.result, errors).toBe('success');
  const others = jobs.map(([job]) => job).filter((job) => job !== 'test');
  expect(others).not.toEqual([]);
  for (const other of others) {
    for (const ended of ['failure', 'cancelled', 'skipped'] satisfies Outcome[]) {
      const run = runWorkflow(small, {}, { [other]: ended });
      expect({ other, ended, test: run.jobs.test!.result }).toEqual({ other, ended, test: 'failure' });
    }
  }
});

// GitHub can tell the workflow that a job with several machines passed although one of them did not.
test('the check that main requires is red when GitHub lists one machine that did not succeed', verySlow, () => {
  const machines = runWorkflow(small)
    .machines.filter(({ job }) => small.jobs[job].strategy)
    .map(({ name }) => name);
  expect(machines).not.toEqual([]);
  for (const machine of machines) {
    for (const listed of ['failure', 'cancelled', 'skipped'] satisfies Outcome[]) {
      const { jobs } = runWorkflow(small, { listed: { [machine]: listed } });
      const { test, ...others } = Object.fromEntries(Object.entries(jobs).map(([job, { result }]) => [job, result]));
      expect(new Set(Object.values(others))).toEqual(new Set(['success']));
      expect({ machine, listed, test }).toEqual({ machine, listed, test: 'failure' });
    }
  }
});

test.each<[string, Partial<World>]>([
  ['does not answer', { fails: 'gh api' }],
  ['lists no machine', { listsNone: true }],
])('the check that main requires is red when GitHub %s', slow, (_, changes) => {
  const { test, ...others } = runWorkflow(small, changes).jobs;

  expect(new Set(Object.values(others).map(({ result }) => result))).toEqual(new Set(['success']));
  expect(test!.result).toBe('failure');
});

test('the check is red when any command fails, and the next level does not start', verySlow, () => {
  const { result, errors, commands } = runWorkflow(small);
  expect(result, errors).toBe('success');
  for (const command of ['npm run check', 'npm test', 'uv run pytest']) expect(commands).toContain(command);

  for (const command of new Set(commands)) {
    const run = runWorkflow(small, { fails: command.replace('curl ', '') });
    expect({ command, test: run.jobs.test!.result }).toEqual({ command, test: 'failure' });
    if (/^(npm run check|npm test|uv run pytest|npm run test:component)\b/.test(command)) {
      expect(run.commands).not.toContainEqual(expect.stringContaining('versions upload'));
    }
    if (command.startsWith('npm run test:smoke')) {
      expect(run.commands).not.toContainEqual(expect.stringContaining('test:e2e'));
    }
  }
});

test('the jobs that run the browser tests get no secrets and may only read', slow, () => {
  const { calls } = runWorkflow(pullRequest);
  const parts = new Set(calls.filter(({ command }) => isBrowserTest(command)).map(({ job }) => job!));

  expect(parts).not.toContain('test');
  expect(parts.size).toBeGreaterThan(0);
  for (const part of parts) {
    expect(rightsOf(pullRequest.jobs[part])).toEqual({ contents: 'read' });
    expect(text(pullRequest.jobs[part])).not.toMatch(/secrets|github\.token/i);
  }
});

test('each secret and each right goes only where it is needed', () => {
  const { jobs: _, ...settings } = pullRequest;
  expect(settings).toEqual({
    name: expect.any(String),
    // Not `pull_request_target`, which gives the secrets to forks.
    on: 'pull_request',
    permissions: { contents: 'read' },
    // One group for all would let a pull request stop the checks of another.
    concurrency: {
      group: expect.stringMatching(/\{\{ github\.(ref|head_ref|event)\b/),
      'cancel-in-progress': expect.any(Boolean),
    },
  });

  for (const [name, { steps, ...job }] of jobs) {
    expect(text(job)).not.toContain('secrets');
    expect(job['timeout-minutes']).toEqual(expect.any(Number));
    const looks = text(steps).includes('scripts/inspect.ts');
    const rights = { contents: 'read', ...(looks && { 'id-token': 'write' }) };
    // The second right lets the look ask GitHub for a token, with which it signs in to Anthropic.
    expect(rightsOf(job)).toEqual(name === 'test' ? { actions: 'read' } : rights);
    if (name !== 'test') expect(text(steps)).not.toContain('github.token');
    // The install scripts of the packages would run beside the key or the right to sign in.
    if (looks || text(steps).includes('secrets')) {
      const installs = steps.filter(({ run }: any) => /\bnpm (ci|i|install)\b/.test(run));
      expect(installs).toEqual([{ run: 'npm ci --ignore-scripts' }]);
    }

    for (const { with: options } of steps.filter(({ uses }: any) => uses?.startsWith('actions/checkout@'))) {
      const { 'fetch-depth': depth, ...others } = options;
      // Without a `ref`, every machine takes the commit that the run is for.
      expect(others).toEqual({ 'persist-credentials': false });
      // With the commit before the merge, so that the look can tell what the pull request changes.
      if (looks) expect(depth).toBe(2);
    }
  }

  const steps = jobs.flatMap(([, job]) => job.steps);
  expect(steps.filter((step) => text(step).includes('secrets'))).toEqual([
    {
      name: expect.any(String),
      id: expect.any(String),
      env: {
        CLOUDFLARE_ACCOUNT_ID: '${{ secrets.CLOUDFLARE_ACCOUNT_ID }}',
        CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
        WRANGLER_OUTPUT_FILE_PATH: '${{ runner.temp }}/wrangler.ndjson',
      },
      run: 'bash scripts/upload.sh',
    },
  ]);
  expect(steps.filter(({ run }) => run?.includes('scripts/inspect.ts'))).toEqual([
    {
      name: expect.any(String),
      // Names, not keys: none of them opens anything.
      env: {
        SITE_URL: expect.stringMatching(/^\$\{\{ .+\.outputs\.\w+ \}\}$/),
        ANTHROPIC_FEDERATION_RULE_ID: '${{ vars.ANTHROPIC_FEDERATION_RULE_ID }}',
        ANTHROPIC_ORGANIZATION_ID: '${{ vars.ANTHROPIC_ORGANIZATION_ID }}',
        ANTHROPIC_SERVICE_ACCOUNT_ID: '${{ vars.ANTHROPIC_SERVICE_ACCOUNT_ID }}',
        ANTHROPIC_WORKSPACE_ID: '${{ vars.ANTHROPIC_WORKSPACE_ID }}',
      },
      run: 'node scripts/inspect.ts',
    },
  ]);
});

test('every machine tests the release that is uploaded, also when a newer one comes out during the run', slow, () => {
  const { result, errors, commands, testedReleases } = runWorkflow(pullRequest, { laterRelease: '1.3.0' });
  const uploaded = commands.find((command) => command.includes('versions upload'));

  expect(result, errors).toBe('success');
  expect(testedReleases).toEqual(commands.filter(isBrowserTest).map(() => '1.2.0'));
  expect(uploaded).toContain('--message 1.2.0 ');
});

test('the uploaded build is one that the browser tests ran on, not one like it', slow, () => {
  const { result, errors, testedBuilds, uploadedBuild } = runWorkflow(pullRequest);

  expect(result, errors).toBe('success');
  expect(testedBuilds).toContain(uploadedBuild);
});

test('the version carries its tree, its dataset release and its run, and its address goes to the next steps', slow, () => {
  const { result, errors, calls, commands } = runWorkflow(pullRequest);
  const all = calls.map(({ command }) => command);

  expect(result, errors).toBe('success');
  expect(all).toContain(`npx wrangler versions upload --tag ${tree} --message 1.2.0 72/attempts/2`);
  // Without these three options curl stops at the first 404 of a new address.
  expect(all.find((command) => command.startsWith('curl '))?.split(' ')).toEqual(
    expect.arrayContaining(['--fail', '--retry', '--retry-all-errors', `${address}/it/`]),
  );
  const onSite = commands.filter((command) => /test:(smoke|e2e)/.test(command));
  expect(onSite[0]).toBe(`npm run test:smoke @ ${address}`);
  expect(onSite.length).toBeGreaterThan(1);
  for (const command of onSite.slice(1)) expect(command).toMatch(/^npm run test:e2e\b.* @ /);
  for (const command of onSite) expect(command.endsWith(` @ ${address}`), command).toBe(true);
});

// Without an address in SITE_URL the browser tests would pass on a local build.
test('an upload that gives no address stops the pull request', slow, () => {
  const { jobs, commands } = runWorkflow(pullRequest, { previewUrl: '' });

  expect(jobs.test!.result).toBe('failure');
  expect(commands.at(-1)).toContain('versions upload');
});

// GitHub empties an output of a job that looks like a secret.
test('no browser test starts when the address does not reach the next job', slow, () => {
  const workflow = structuredClone(pullRequest);
  for (const job of Object.values<any>(workflow.jobs)) {
    for (const output of Object.keys(job.outputs ?? {})) job.outputs[output] = '';
  }
  const { jobs, commands } = runWorkflow(workflow);

  expect(commands).toContain(`npm run test:smoke @ ${address}`);
  expect(commands).not.toContainEqual(expect.stringContaining('test:e2e'));
  expect(jobs.test!.result).toBe('failure');
});

// GitHub leaves the secrets empty for a pull request from a fork.
test('a pull request from a fork is stopped before the upload and says why', slow, () => {
  const { jobs, commands, printed } = runWorkflow(pullRequest, { token: '' });

  expect(jobs.test!.result).toBe('failure');
  expect(commands).toContainEqual(expect.stringContaining('npm run test:component'));
  expect(commands).not.toContainEqual(expect.stringMatching(/wrangler|test:(smoke|e2e)/));
  expect(printed).toMatch(/^::error::.*fork/m);
});
