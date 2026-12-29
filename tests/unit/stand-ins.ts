import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect } from 'vitest';
import { parse } from 'yaml';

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
  // How many answers of the site still show the version before, after a switch.
  late: 2,
  // How often Cloudflare refuses to go back: it can be out of order just then.
  refusals: 1,
  // A command that fails, and the exit code it fails with.
  fails: '',
  exitCode: 1,
  // Empty in a pull request from a fork.
  token: 'key',
  // Empty when the account shows no address for a version.
  previewUrl: 'https://99999999-histoire-vda-it.example.workers.dev',
};
export type World = Omit<typeof mergedPullRequest, 'versions' | 'runs'> & { versions: object[]; runs: object };

// Exit code of a command during which somebody cancels the run.
export const cancelled = 99;

/** The folder in which the commands of a test run. */
let folder: string;
let answers: Record<string, string>;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'live-'));
  mkdirSync(join(folder, 'bin'));
  mkdirSync(join(folder, 'public/data'), { recursive: true });
  symlinkSync(join(root, 'scripts'), join(folder, 'scripts'));
  const standIn = readFileSync(join(root, 'tests/unit/stand-in.sh'));
  for (const command of ['git', 'npx', 'npm', 'uv', 'gh', 'curl', 'sleep']) {
    writeFileSync(join(folder, 'bin', command), standIn, { mode: 0o755 });
  }
});

afterEach(() => rmSync(folder, { recursive: true }));

/** Sets what the stand-ins answer: `changes` say what differs from a merged and tested pull request. */
export function prepare(changes: Partial<World>) {
  const world = { ...mergedPullRequest, ...changes };
  const files = {
    'versions.json': JSON.stringify(world.versions),
    'runs.json': JSON.stringify(world.runs),
    'public/data/release.json': JSON.stringify({ release: world.releaseInBuild || world.newestRelease }),
    online: world.online,
    before: world.online,
    pending: '0',
    refusals: String(world.refusals),
    calls: '',
    'wrangler.ndjson': '',
  };
  rmSync(join(folder, 'uv-installed'), { force: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
  answers = {
    TREE: tree,
    NEWEST_RELEASE: world.newestRelease,
    LATE: String(world.late),
    FAILS: world.fails,
    EXIT_CODE: String(world.exitCode),
    PREVIEW_URL: world.previewUrl,
    UPLOADED: uploaded,
  };
  return world;
}

/** Runs a command in the folder, with the stand-ins before the real programs. */
export function start(command: string, options: string[], env: Record<string, string>) {
  const { error, ...result } = spawnSync(command, options, {
    cwd: folder,
    encoding: 'utf8',
    timeout: 20_000,
    // Nothing else of the shell that runs the tests: it can hold a key.
    env: {
      ...answers,
      PATH: `${join(folder, 'bin')}:${process.env.PATH}`,
      GITHUB_REPOSITORY: 'Tsadoq/histoire.vda.it',
      ...env,
    },
  });
  // A command that hangs did not fail.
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
export const stepsOf = (workflow: any) => (Object.values(workflow.jobs) as { steps: Step[] }[])[0]!.steps;

export type Outcome = 'success' | 'failure' | 'cancelled' | 'skipped';

/** Runs the job of a workflow as GitHub does on `main`, in the prepared folder. */
export function runJob(workflow: any, changes: Partial<World> = {}) {
  const { token } = prepare(changes);
  const [job, ...otherJobs] = Object.values(workflow.jobs) as Record<string, unknown>[];
  // Whatever this function does not know could change what GitHub does.
  expect(otherJobs).toEqual([]);
  expect(['if', 'runs-on', 'timeout-minutes', 'steps']).toEqual(expect.arrayContaining(Object.keys(job!)));

  let result: Outcome = 'success';
  let printed = '';
  const actions: string[] = [];
  const outcomes: Record<string, Outcome> = {};
  const steps: Record<string, { outcome: Outcome; conclusion: Outcome; outputs: Record<string, string> }> = {};
  // GitHub reads a missing output as an empty text.
  const outputs = (values = {}) => new Proxy(values, { get: (all: any, name) => all[name] ?? '' });
  for (const { id } of stepsOf(workflow)) {
    if (id) steps[id] = { outcome: 'skipped', conclusion: 'skipped', outputs: outputs() };
  }
  const context = {
    steps,
    secrets: { CLOUDFLARE_ACCOUNT_ID: 'account', CLOUDFLARE_API_TOKEN: token, GITHUB_TOKEN: 'token' },
    github: { token: 'token', repository: 'Tsadoq/histoire.vda.it' },
    runner: { temp: folder },
    success: () => result === 'success',
    failure: () => result === 'failure',
    cancelled: () => result === 'cancelled',
    always: () => true,
  };
  // The operators and texts of GitHub's expressions mean the same in JavaScript.
  const evaluate = (expression: string) =>
    new Function(...Object.keys(context), `return (${expression});`)(...Object.values(context));
  const fill = (text: string) => String(text).replace(/\$\{\{(.+?)\}\}/g, (_, expression) => evaluate(expression));

  for (const [index, step] of stepsOf(workflow).entries()) {
    expect(['name', 'id', 'if', 'uses', 'with', 'env', 'run']).toEqual(expect.arrayContaining(Object.keys(step)));
    const condition = String(step.if ?? 'success()').replace(/^\$\{\{(.+)\}\}$/, '$1');
    const asksForResult = /\b(success|failure|cancelled|always)\(\)/.test(condition);
    if (!evaluate(asksForResult ? condition : `success() && (${condition})`)) continue;

    if (step.uses) {
      actions.push(step.uses);
      if (step.uses.startsWith('astral-sh/setup-uv@')) writeFileSync(join(folder, 'uv-installed'), '');
    }
    let outcome: Outcome = 'success';
    const output = join(folder, `output-${index}`);
    if (step.run) {
      const env = Object.entries(step.env ?? {}).map(([name, value]) => [name, fill(value)]);
      const { status, stdout } = start('bash', ['-e', '-c', fill(step.run)], {
        ...Object.fromEntries(env),
        GITHUB_OUTPUT: output,
        GITHUB_RUN_ID: '72',
        GITHUB_RUN_ATTEMPT: '2',
      });
      printed += stdout;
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

  const contentOf = (name: string) => readFileSync(join(folder, name), 'utf8').trim();
  const calls = contentOf('calls')
    .split('\n')
    .map((line) => ({ key: line.startsWith('key\t'), command: line.replace(/^.*?\t/, '') }));
  return {
    result,
    outcomes,
    actions,
    printed,
    calls,
    // Without the commands that only read or wait.
    commands: calls
      .map(({ command }) => command.replace(/^curl .*(https:\S+).*/, 'curl $1'))
      .filter((command) => !/^(git |gh |sleep |curl https:\/\/histoire\.vda\.it|npx wrangler .*--json)/.test(command)),
    online: contentOf('online'),
  };
}
