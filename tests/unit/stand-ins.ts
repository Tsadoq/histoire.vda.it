import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect } from 'vitest';
import { parse } from 'yaml';
import type { GitHub } from './github';

const root = fileURLToPath(new URL('../../', import.meta.url));

export const tree = '5e1f'.repeat(16);
export const otherTree = '07e4'.repeat(16);

export const former = '11111111-1111-4111-8111-111111111111';
export const tested = '22222222-2222-4222-8222-222222222222';
export const failed = '33333333-3333-4333-8333-333333333333';
// The id that the stand-in for wrangler gives to an upload.
export const uploaded = '99999999-9999-4999-8999-999999999999';

/** A version as `wrangler versions list --json` prints it, uploaded by the attempt `run`. */
export const version = (id: string, time: string, run: string, files = tree, release = '1.2.0') => ({
  id,
  metadata: { created_on: `2026-12-28T${time}:30.123456Z`, source: 'wrangler' },
  annotations: { 'workers/tag': files, 'workers/message': `${release} ${run}`, 'workers/triggered_by': 'upload' },
});

export const mergedPullRequest = {
  newestRelease: '1.2.0',
  // The release that a build takes, when a newer one came out since the decision.
  releaseInBuild: '',
  online: former,
  versions: [
    version(former, '08:10', '70/attempts/1', otherTree),
    // Uploaded by hand, without a tag and a message.
    { ...version('66666666-6666-4666-8666-666666666666', '09:00', ''), annotations: undefined },
    { ...version('77777777-7777-4777-8777-777777777777', '09:01', ''), annotations: { 'workers/triggered_by': 'upload' } },
    version(tested, '10:10', '71/attempts/2'),
  ],
  // What GitHub says about the attempts that it still knows.
  runs: { '70/attempts/1': 'success', '71/attempts/1': 'failure', '71/attempts/2': 'success' },
  // Answers of the site that still show the version before, in their order: each so many seconds after the switch or
  // later, at this address or at any.
  oldAnswers: [[0], [0]],
  // Requests that get no answer, given in the same way.
  noAnswers: [],
  // How often Cloudflare refuses to go back: it can be out of order just then.
  refusals: 1,
  // A command that fails, and the exit code it fails with.
  fails: '',
  exitCode: 1,
  // Empty in a pull request from a fork.
  token: 'key',
  // Empty when the account shows no address for a version.
  previewUrl: 'https://99999999-histoire-vda-it.example.workers.dev',
  // The places of the dataset releases that can be downloaded.
  releases: {},
  // Without a line break at its end, as an editor can leave it.
  branches: { main: '1.0.5' },
  pullRequests: [],
  mayOpen: true,
};
export interface Place {
  id: string;
  toponym: string;
}
type Moment = [second: number, address?: string];
export type World = Omit<typeof mergedPullRequest, 'versions' | 'runs' | 'releases' | 'oldAnswers' | 'noAnswers' | keyof GitHub> &
  GitHub & {
    versions: object[];
    runs: object;
    releases: Record<string, Place[]>;
    oldAnswers: Moment[];
    noAnswers: Moment[];
  };

// Exit code of a command during which somebody cancels the run.
export const cancelled = 99;

/** The folder in which the commands of a test run. */
let folder: string;
let answers: Record<string, string>;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'live-'));
  mkdirSync(join(folder, 'bin'));
  mkdirSync(join(folder, 'releases'));
  symlinkSync(join(root, 'scripts'), join(folder, 'scripts'));
  const standIn = readFileSync(join(root, 'tests/unit/stand-in.sh'));
  for (const command of ['git', 'npx', 'npm', 'uv', 'gh', 'curl', 'sleep', 'date']) {
    writeFileSync(join(folder, 'bin', command), standIn, { mode: 0o755 });
  }
});

afterEach(() => rmSync(folder, { recursive: true }));

const linesOf = (moments: Moment[]) => moments.map((moment) => `${moment.join(' ')}\n`).join('');

/** Sets what the stand-ins answer: `changes` say what differs from a merged and tested pull request. */
export function prepare(changes: Partial<World>) {
  const world = { ...mergedPullRequest, ...changes } as World;
  const { branches, pullRequests, mayOpen, brokenList } = world;
  mkdirSync(join(folder, 'public/data'), { recursive: true });
  const files: Record<string, string> = {
    'versions.json': JSON.stringify(world.versions),
    'runs.json': JSON.stringify(world.runs),
    'public/data/release.json': JSON.stringify({ release: world.releaseInBuild || world.newestRelease }),
    online: world.online,
    before: world.online,
    clock: '1798534871',
    'old-answers': linesOf(world.oldAnswers),
    'no-answers': linesOf(world.noAnswers),
    refusals: String(world.refusals),
    calls: '',
    'wrangler.ndjson': '',
    'github.json': JSON.stringify({ branches, pullRequests, mayOpen, brokenList }),
  };
  for (const [release, places] of Object.entries(world.releases)) {
    // As large as the real file, which is more than a program reads from a command unless told to.
    const metadata = { version: release, notes: ['.'.repeat(11_000_000)] };
    files[`releases/${release}.json`] = JSON.stringify({ metadata, places });
  }
  for (const left of ['uv-installed', 'switched']) rmSync(join(folder, left), { force: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
  answers = {
    TREE: tree,
    NEWEST_RELEASE: world.newestRelease,
    FAILS: world.fails,
    EXIT_CODE: String(world.exitCode),
    PREVIEW_URL: world.previewUrl,
    UPLOADED: uploaded,
    GITHUB_STAND_IN: join(root, 'tests/unit/github.ts'),
  };
  return world;
}

/** Runs a command in the folder, with the stand-ins before the real programs. */
export function start(command: string, options: string[], env: Record<string, string>) {
  const { error, ...result } = spawnSync(command, options, {
    cwd: folder,
    encoding: 'utf8',
    // A wait of five minutes starts hundreds of stand-ins, which takes a busy computer more than 20 seconds.
    timeout: 50_000,
    // Nothing else of the shell that runs the tests: it can hold a key.
    env: {
      ...answers,
      PATH: `${join(folder, 'bin')}:${process.env.PATH}`,
      GITHUB_REPOSITORY: 'Tsadoq/histoire.vda.it',
      ...env,
    },
  });
  // A command that hangs did not fail. A wait that counts with bash's SECONDS ends here too: the stand-ins' clock
  // does not move it.
  if (error) throw error;
  return result;
}

export const onlyFormer = [version(former, '08:10', '70/attempts/1', otherTree)];

interface Step {
  name?: string;
  id?: string;
  if?: string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
}

const read = (name: string) => parse(readFileSync(join(root, '.github/workflows', name), 'utf8'));
export const pullRequest = read('pull-request.yml');
export const live = read('live.yml');

interface Job {
  needs?: string | string[];
  if?: string;
  outputs?: Record<string, string>;
  steps: Step[];
}
const jobsOf = (workflow: any) => Object.entries(workflow.jobs) as [string, Job][];
export const stepsOf = (workflow: any) => jobsOf(workflow)[0]![1].steps;

export type Outcome = 'success' | 'failure' | 'cancelled' | 'skipped';
interface JobResult {
  result: Outcome;
  outputs: Record<string, string>;
}

// GitHub reads a missing output or variable as an empty text.
const outputs = (values = {}) => new Proxy(values, { get: (all: any, name) => all[name] ?? '' });

/** Reads GitHub's expressions, whose operators and texts mean the same in JavaScript. `results` are those before. */
function reader(values: object, results: () => Outcome[]) {
  const context = {
    ...values,
    success: () => results().every((result) => result === 'success'),
    failure: () => results().includes('failure'),
    cancelled: () => results().includes('cancelled'),
    always: () => true,
  };
  const evaluate = (expression: string) =>
    new Function(...Object.keys(context), `return (${expression});`)(...Object.values(context));
  return {
    fill: (text: string) => String(text).replace(/\$\{\{(.+?)\}\}/g, (_, expression) => evaluate(expression)),
    holds(text = 'success()') {
      const condition = String(text).replace(/^\$\{\{(.+)\}\}$/, '$1');
      const asksForResult = /\b(success|failure|cancelled|always)\(\)/.test(condition);
      return Boolean(evaluate(asksForResult ? condition : `success() && (${condition})`));
    },
  };
}

/** Runs the jobs of a workflow as GitHub does on `main`, one after the other, in the prepared folder. */
export function runWorkflow(workflow: any, changes: Partial<World> = {}) {
  const { token, releaseInBuild } = prepare(changes);
  const github = { token: 'token', repository: 'Tsadoq/histoire.vda.it', ref: 'refs/heads/main' };
  const secrets = { CLOUDFLARE_ACCOUNT_ID: 'account', CLOUDFLARE_API_TOKEN: token, GITHUB_TOKEN: 'token' };
  const jobs: Record<string, JobResult> = {};
  let printed = '';
  let errors = '';
  const actions: string[] = [];
  const outcomes: Record<string, Outcome> = {};

  for (const [name, job] of jobsOf(workflow)) {
    // Whatever this function does not know could change what GitHub does.
    expect(['name', 'needs', 'if', 'permissions', 'outputs', 'runs-on', 'timeout-minutes', 'steps']).toEqual(
      expect.arrayContaining(Object.keys(job)),
    );
    const needs = Object.fromEntries([job.needs ?? []].flat().map((needed) => [needed, jobs[needed]!]));
    const resultsBefore = () => Object.values(needs).map(({ result }) => result);
    if (reader({ github, needs }, resultsBefore).holds(job.if)) {
      jobs[name] = runSteps(name, job, needs);
    } else {
      jobs[name] = { result: 'skipped', outputs: outputs() };
    }
  }

  function runSteps(name: string, job: Job, needs: Record<string, JobResult>): JobResult {
    let result: Outcome = 'success';
    const steps: Record<string, { outcome: Outcome; conclusion: Outcome; outputs: Record<string, string> }> = {};
    for (const { id } of job.steps) {
      if (id) steps[id] = { outcome: 'skipped', conclusion: 'skipped', outputs: outputs() };
    }
    const { fill, holds } = reader({ steps, needs, secrets, vars: outputs(), github, runner: { temp: folder } }, () => [result]);
    // Each job gets a new machine, without what the job before installed or built.
    if (Object.keys(needs).length > 0) {
      for (const left of ['uv-installed', 'public', 'wrangler.ndjson']) {
        rmSync(join(folder, left), { recursive: true, force: true });
      }
      if (releaseInBuild) answers.NEWEST_RELEASE = releaseInBuild;
    }

    for (const [index, step] of job.steps.entries()) {
      expect(['name', 'id', 'if', 'uses', 'with', 'env', 'run']).toEqual(expect.arrayContaining(Object.keys(step)));
      if (!holds(step.if)) continue;

      if (step.uses) {
        actions.push(step.uses);
        if (step.uses.startsWith('astral-sh/setup-uv@')) writeFileSync(join(folder, 'uv-installed'), '');
      }
      let outcome: Outcome = 'success';
      const output = join(folder, `output-${name}-${index}`);
      if (step.run) {
        const env = Object.entries(step.env ?? {}).map(([name, value]) => [name, fill(value)]);
        const { status, stdout, stderr } = start('bash', ['-e', '-c', fill(step.run)], {
          ...Object.fromEntries(env),
          GITHUB_OUTPUT: output,
          GITHUB_RUN_ID: '72',
          GITHUB_RUN_ATTEMPT: '2',
        });
        printed += stdout;
        errors += stderr;
        if (status !== 0) outcome = status === cancelled ? 'cancelled' : 'failure';
      }
      if (outcome !== 'success' && result === 'success') result = outcome;
      if (step.name) outcomes[step.name] = outcome;
      if (step.id) {
        const lines = existsSync(output) ? readFileSync(output, 'utf8').split('\n').filter(Boolean) : [];
        const values = Object.fromEntries(lines.map((line) => line.split(/=(.*)/s).slice(0, 2)));
        steps[step.id] = { outcome, conclusion: outcome, outputs: outputs(values) };
      }
    }

    const shared = Object.entries(job.outputs ?? {}).map(([output, value]) => [output, fill(value)]);
    return { result, outputs: outputs(Object.fromEntries(shared)) };
  }

  const contentOf = (name: string) => readFileSync(join(folder, name), 'utf8').trim();
  const calls = contentOf('calls')
    .split('\n')
    .map((line) => {
      const [, second, key, command] = /^(\d+)\t(.*?)\t(.*)$/.exec(line)!;
      return { second: Number(second), key: key === 'key', command: command! };
    });
  const results = Object.values(jobs).map(({ result }) => result);
  const { branches, pullRequests }: GitHub = JSON.parse(contentOf('github.json'));
  return {
    result: (['cancelled', 'failure'] as const).find((result) => results.includes(result)) ?? 'success',
    // Of each job, in the order of the workflow.
    results,
    outcomes,
    actions,
    printed,
    errors,
    branches,
    pullRequests,
    calls,
    // Without the commands that only read or wait.
    commands: calls
      .map(({ command }) => command.replace(/^curl .*(https:\S+).*/, 'curl $1'))
      .filter((command) => !/^(git |gh |sleep |date |curl https:\/\/histoire\.vda\.it|npx wrangler .*--json)/.test(command)),
    online: contentOf('online'),
  };
}
