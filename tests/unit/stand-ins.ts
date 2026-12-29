import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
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
  // The release that every build after the first one takes, when a newer one came out during the run.
  laterRelease: '',
  // What GitHub's list of the run's machines says, where it differs from what the workflow is told.
  listed: {},
  // Whether GitHub's list of the run's machines is empty.
  listsNone: false,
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
export type World = Omit<typeof mergedPullRequest, 'versions' | 'runs' | 'listed' | 'releases' | 'oldAnswers' | 'noAnswers' | keyof GitHub> &
  GitHub & {
    versions: object[];
    runs: object;
    listed: Record<string, Outcome>;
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
    'tested-releases': '',
    'tested-builds': '',
    'uploaded-build': '',
    'machines.json': '[]',
    'github.json': JSON.stringify({ branches, pullRequests, mayOpen, brokenList }),
  };
  for (const [release, places] of Object.entries(world.releases)) {
    // As large as the real file, which is more than a program reads from a command unless told to.
    const metadata = { version: release, notes: ['.'.repeat(11_000_000)] };
    files[`releases/${release}.json`] = JSON.stringify({ metadata, places });
  }
  for (const left of ['uv-installed', 'switched', 'data-built', 'dist', 'artifacts']) {
    rmSync(join(folder, left), { recursive: true, force: true });
  }
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
  answers = {
    TREE: tree,
    NEWEST_RELEASE: world.newestRelease,
    RELEASE_IN_BUILD: world.releaseInBuild || world.newestRelease,
    LATER_RELEASE: world.laterRelease,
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
  name?: string;
  needs?: string | string[];
  if?: string;
  strategy?: { 'fail-fast'?: boolean; 'max-parallel'?: number; matrix: Record<string, unknown[]> };
  outputs?: Record<string, string>;
  steps: Step[];
}
const jobsOf = (workflow: any) => Object.entries(workflow.jobs) as [string, Job][];
/** The values of `matrix` on each machine that a job starts. */
function machinesOf({ strategy }: Job): Record<string, unknown>[] {
  if (!strategy) return [{}];
  expect(['fail-fast', 'max-parallel', 'matrix']).toEqual(expect.arrayContaining(Object.keys(strategy)));
  let machines: Record<string, unknown>[] = [{}];
  for (const [name, values] of Object.entries(strategy.matrix)) {
    // These two change the list in ways that are not played here.
    expect(['include', 'exclude']).not.toContain(name);
    expect(values).toEqual(expect.any(Array));
    machines = machines.flatMap((machine) => values.map((value) => ({ ...machine, [name]: value })));
  }
  return machines;
}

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
    contains: (all: string | unknown[], one: string) => all.includes(one),
    join: (all: unknown[], separator = ',') => all.join(separator),
  };
  const evaluate = (expression: string) => {
    const script = expression
      .replace(/\b([\w.-]+)\.\*\.([\w-]+)/g, "Object.values($1).map((each) => each['$2'])")
      // GitHub has no minus: a hyphen belongs to the name.
      .replace(/\.(\w+(?:-\w+)+)/g, "['$1']");
    return new Function(...Object.keys(context), `return (${script});`)(...Object.values(context));
  };
  return {
    fill: (text: string) => String(text).replace(/\$\{\{(.+?)\}\}/g, (_, expression) => evaluate(expression)),
    holds(text = 'success()') {
      const condition = String(text).replace(/^\$\{\{(.+)\}\}$/, '$1');
      const asksForResult = /\b(success|failure|cancelled|always)\(\)/.test(condition);
      return Boolean(evaluate(asksForResult ? condition : `success() && (${condition})`));
    },
  };
}

/** Plays the two actions that hand files from job to job. Says whether the action passes. */
function handOver(action: string, options: Record<string, string>) {
  const { name = 'artifact', path = '.', ...others } = options;
  const kept = join(folder, 'artifacts', name);
  if (action === 'download') {
    // Any other option, such as `run-id`, could bring the files of another run.
    expect(others).toEqual({});
    if (!existsSync(kept)) return false;
    cpSync(kept, join(folder, path), { recursive: true });
    return true;
  }
  expect(['retention-days', 'if-no-files-found', 'compression-level']).toEqual(expect.arrayContaining(Object.keys(others)));
  // Patterns are not played here.
  expect(path).not.toMatch(/[*?![]/);
  const paths = path.split('\n').map((line) => line.trim()).filter(Boolean);
  const found = paths.map((path) => join(folder, path)).filter((path) => existsSync(path));
  // A name can be taken once in a run.
  if (existsSync(kept)) return false;
  if (found.length === 0) return others['if-no-files-found'] !== 'error';
  // One folder is kept without its own name, several paths with what they do not share.
  let shared = found.length === 1 && statSync(found[0]!).isDirectory() ? found[0]! : dirname(found[0]!);
  while (!found.every((path) => path === shared || path.startsWith(`${shared}/`))) shared = dirname(shared);
  for (const path of found) cpSync(path, join(kept, relative(shared, path)), { recursive: true });
  return true;
}

/**
 * Runs the jobs of a workflow as GitHub does on `main`, one after the other, in the prepared folder. A job in `ended`
 * does not run: it has that result.
 */
export function runWorkflow(workflow: any, changes: Partial<World> = {}, ended: Record<string, Outcome> = {}) {
  const { token, releaseInBuild, listed, listsNone } = prepare(changes);
  const github = { token: 'token', repository: 'Tsadoq/histoire.vda.it', ref: 'refs/heads/main' };
  const secrets = { CLOUDFLARE_ACCOUNT_ID: 'account', CLOUDFLARE_API_TOKEN: token, GITHUB_TOKEN: 'token' };
  const jobs: Record<string, JobResult> = {};
  let printed = '';
  let errors = '';
  const actions: string[] = [];
  const outcomes: Record<string, Outcome> = {};
  // The job of each call.
  const callers: string[] = [];
  const machinesSoFar: { job: string; name: string; conclusion: Outcome | null }[] = [];
  /** Puts a machine on GitHub's list, where it has no conclusion while it runs. */
  function list(job: string, name: string, conclusion: Outcome | null) {
    const ended = machinesSoFar.filter((machine) => machine.conclusion);
    machinesSoFar.splice(0, Infinity, ...ended, { job, name, conclusion: conclusion && (listed[name] ?? conclusion) });
    writeFileSync(join(folder, 'machines.json'), JSON.stringify(listsNone ? [] : machinesSoFar));
  }

  const waiting = new Map(jobsOf(workflow));
  while (waiting.size > 0) {
    const next = [...waiting].find(([, job]) => [job.needs ?? []].flat().every((needed) => jobs[needed]));
    if (!next) throw new Error(`These jobs never start: ${[...waiting.keys()]}`);
    waiting.delete(next[0]);
    runJob(...next);
  }

  function runJob(name: string, job: Job) {
    // Whatever this function does not know could change what GitHub does.
    expect(['name', 'needs', 'if', 'permissions', 'strategy', 'outputs', 'runs-on', 'timeout-minutes', 'steps']).toEqual(
      expect.arrayContaining(Object.keys(job)),
    );
    const needs = Object.fromEntries([job.needs ?? []].flat().map((needed) => [needed, jobs[needed]!]));
    const resultsBefore = () => Object.values(needs).map(({ result }) => result);
    if (ended[name] || !reader({ github, needs }, resultsBefore).holds(job.if)) {
      jobs[name] = { result: ended[name] ?? 'skipped', outputs: outputs() };
      list(name, job.name ?? name, jobs[name].result);
      return;
    }
    const machines = machinesOf(job);
    const done: JobResult[] = [];
    for (const [index, matrix] of machines.entries()) {
      const strategy = { 'job-index': index, 'job-total': machines.length };
      const values = Object.values(matrix).join(', ');
      // GitHub lists the name that a job shows, and adds the values of `matrix` to one that does not use them.
      const listedName = job.name?.includes('${{')
        ? reader({ github, needs, matrix, strategy }, resultsBefore).fill(job.name)
        : `${job.name ?? name}${values && ` (${values})`}`;
      if (job.strategy?.['fail-fast'] !== false && done.some(({ result }) => result === 'failure')) {
        list(name, listedName, 'cancelled');
        continue;
      }
      list(name, listedName, null);
      done.push(runSteps(`${name}-${index}`, job, needs, { matrix, strategy }));
      list(name, listedName, done.at(-1)!.result);
      while (callers.length < contentOf('calls').split('\n').filter(Boolean).length) callers.push(name);
    }
    const worst = (['failure', 'cancelled'] as const).find((result) => done.some((machine) => machine.result === result));
    jobs[name] = { result: worst ?? 'success', outputs: done.at(-1)!.outputs };
  }

  function runSteps(name: string, job: Job, needs: Record<string, JobResult>, machine: object): JobResult {
    let result: Outcome = 'success';
    const steps: Record<string, { outcome: Outcome; conclusion: Outcome; outputs: Record<string, string> }> = {};
    for (const { id } of job.steps) {
      if (id) steps[id] = { outcome: 'skipped', conclusion: 'skipped', outputs: outputs() };
    }
    const values = { steps, needs, secrets, vars: outputs(), github, runner: { temp: folder }, ...machine };
    const { fill, holds } = reader(values, () => [result]);
    // Each job gets a new machine, without what another one installed or built.
    for (const left of ['uv-installed', 'public', 'dist', 'wrangler.ndjson']) {
      rmSync(join(folder, left), { recursive: true, force: true });
    }
    if (Object.keys(needs).length > 0 && releaseInBuild) answers.NEWEST_RELEASE = releaseInBuild;

    for (const [index, step] of job.steps.entries()) {
      expect(['name', 'id', 'if', 'uses', 'with', 'env', 'run']).toEqual(expect.arrayContaining(Object.keys(step)));
      if (!holds(step.if)) continue;

      if (step.uses) {
        actions.push(step.uses);
        if (step.uses.startsWith('astral-sh/setup-uv@')) writeFileSync(join(folder, 'uv-installed'), '');
      }
      let outcome: Outcome = 'success';
      const artifact = /^actions\/(upload|download)-artifact@/.exec(step.uses ?? '')?.[1];
      if (artifact) {
        const options = Object.entries(step.with ?? {}).map(([name, value]) => [name, fill(String(value))]);
        if (!handOver(artifact, Object.fromEntries(options))) outcome = 'failure';
      }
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

  function contentOf(name: string) {
    return readFileSync(join(folder, name), 'utf8').trim();
  }
  const calls = contentOf('calls')
    .split('\n')
    .filter(Boolean)
    .map((line, index) => {
      const [, second, key, command] = /^(\d+)\t(.*?)\t(.*)$/.exec(line)!;
      return { second: Number(second), key: key === 'key', command: command!, job: callers[index]! };
    });
  const results = jobsOf(workflow).map(([name]) => jobs[name]!.result);
  const { branches, pullRequests }: GitHub = JSON.parse(contentOf('github.json'));
  return {
    result: (['cancelled', 'failure'] as const).find((result) => results.includes(result)) ?? 'success',
    // Of each job, in the order of the workflow.
    results,
    jobs,
    machines: machinesSoFar,
    outcomes,
    // The release that each start of the browser tests had in its data.
    testedReleases: contentOf('tested-releases').split('\n').filter(Boolean),
    // Each build has its own number.
    testedBuilds: contentOf('tested-builds').split('\n').filter(Boolean),
    uploadedBuild: contentOf('uploaded-build'),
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
