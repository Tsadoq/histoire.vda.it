import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import { parse } from 'yaml';
import { checkOut, type Editor, removeCheckout } from '../checkout';
import type { GitHub } from './github';

const root = fileURLToPath(new URL('../../', import.meta.url));

export const tree = '5e1f'.repeat(16);
export const otherTree = '07e4'.repeat(16);
// The files of `main` after a later merge.
export const laterTree = '1a7e'.repeat(16);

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
  // The files of `main`, those after a merge that comes just after the run has first asked for them, and those of the
  // commit that the run started from.
  main: tree,
  mainLater: '',
  startedFrom: tree,
  branch: 'main',
  // What the pull request, or the last merge, changes.
  change: (({ touch }) => touch('src/components/home/Scene.astro')) as (editor: Editor) => void,
  // Whether each job starts all its machines, and not only the first and the last: that takes much longer.
  allMachines: false,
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
  // Whether somebody cancels the run. A job whose time is up ends as cancelled too, but then `cancelled()` is false.
  cancelled: false,
  // How often Cloudflare refuses a command after the switch: it can be out of order just then.
  refusals: 1,
  // A command that fails, and the exit code it fails with.
  fails: '',
  exitCode: 1,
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
export type World = Omit<typeof mergedPullRequest, 'versions' | 'runs' | 'listed' | 'releases' | 'oldAnswers' | keyof GitHub> &
  GitHub & {
    versions: object[];
    runs: object;
    listed: Record<string, Outcome>;
    releases: Record<string, Place[]>;
    oldAnswers: Moment[];
  };

// Not the stand-in, also when a test runs inside of one.
const git = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();

/** The folder in which the commands of a test run. */
let folder: string;
let answers: Record<string, string>;
/** What a checkout of `main` gets now. */
let main: string | undefined;
/** The commits of the last change, which the next run mostly has too. */
let repository: string | undefined;
let lastChange: World['change'] | undefined;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'live-'));
  mkdirSync(join(folder, 'bin'));
  mkdirSync(join(folder, 'releases'));
  symlinkSync(join(root, 'scripts'), join(folder, 'scripts'));
  main = undefined;
  const standIn = readFileSync(join(root, 'tests/unit/stand-in.sh'));
  for (const command of ['git', 'node', 'npx', 'npm', 'uv', 'gh', 'curl', 'sleep', 'date']) {
    writeFileSync(join(folder, 'bin', command), standIn, { mode: 0o755 });
  }
});

afterEach(() => rmSync(folder, { recursive: true }));
afterAll(removeCheckout);

/** The answers that differ from command to command, empty at the start of a run. */
const records = ['calls', 'on-site', 'tested-releases', 'tested-builds'];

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
    message: '71',
    before: world.online,
    clock: '1798534871',
    'old-answers': linesOf(world.oldAnswers),
    refusals: String(world.refusals),
    ...Object.fromEntries(records.map((name) => [name, ''])),
    'wrangler.ndjson': '',
    'uploaded-build': '',
    'machines.json': '[]',
    'github.json': JSON.stringify({ branches, pullRequests, mayOpen, brokenList }),
    // A script that is tested alone finds its machine ready.
    checkout: `${world.main} 0\n`,
    installed: '',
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
  main = world.main;
  answers = {
    NODE: process.execPath,
    GIT: git,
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
export const night = read('night.yml');

type Rights = Record<string, string>;
interface Job {
  name?: string;
  needs?: string | string[];
  if?: string;
  permissions?: Rights;
  strategy?: { 'fail-fast'?: boolean; 'max-parallel'?: number; matrix: string | Record<string, unknown> };
  outputs?: Record<string, string>;
  steps: Step[];
  /** Another workflow of the repository, in place of `steps`. */
  uses?: string;
  with?: Record<string, unknown>;
  secrets?: 'inherit' | Record<string, string>;
}
const entriesOf = (workflow: any) => Object.entries(workflow.jobs) as [string, Job][];
function calledBy({ uses }: Job) {
  const name = /^\.\/\.github\/workflows\/([\w-]+\.yml)$/.exec(uses!)?.[1];
  if (!name) throw new Error(`${uses} is not known here`);
  const workflow = read(name);
  expect(['name', 'on', 'permissions', 'jobs']).toEqual(expect.arrayContaining(Object.keys(workflow)));
  return workflow;
}

/** All jobs with their rights, also those of the workflows that it calls: `checks / code` is `code` in what `checks` calls. */
export function jobsOf(workflow: any, prefix = '', given?: Rights): { name: string; job: Job; rights: Rights }[] {
  return entriesOf(workflow).flatMap(([name, job]) => {
    const rights = job.permissions ?? workflow.permissions ?? given;
    for (const [right, value] of given ? Object.entries<string>(rights) : []) {
      // GitHub does not start a run in which a called workflow asks for more than its caller has.
      expect([given![right], 'write'], `${prefix}${name} asks for ${right}: ${value}`).toContain(value);
    }
    const inner = job.uses ? jobsOf(calledBy(job), `${prefix}${name} / `, rights) : [];
    return [{ name: `${prefix}${name}`, job, rights }, ...inner];
  });
}

export type Outcome = 'success' | 'failure' | 'cancelled' | 'skipped';
interface JobResult {
  result: Outcome;
  outputs: Record<string, string>;
}

// GitHub reads a missing output or variable as an empty text.
const outputs = (values = {}) => new Proxy(values, { get: (all: any, name) => all[name] ?? '' });
const variables = new Proxy({}, { get: (_, name) => `the variable ${String(name)}` });
const mapValues = <To>(all: object | undefined, change: (value: any) => To): Record<string, To> =>
  Object.fromEntries(Object.entries(all ?? {}).map(([name, value]) => [name, change(value)]));

/** Reads GitHub's expressions, whose operators and texts mean the same in JavaScript. `results` are those before. */
function reader(values: object, results: () => Outcome[] = () => [], cancelled = false) {
  const context = {
    ...values,
    success: () => results().every((result) => result === 'success'),
    failure: () => results().includes('failure'),
    cancelled: () => cancelled,
    always: () => true,
    contains: (all: string | unknown[], one: string) => all.includes(one),
    join: (all: unknown[], separator = ',') => all.join(separator),
    fromJSON: JSON.parse,
    toJSON: JSON.stringify,
  };
  const evaluate = (expression: string) => {
    const script = expression
      .replace(/\b([\w.-]+)\.\*\.([\w-]+)/g, "Object.values($1).map((each) => each['$2'])")
      // GitHub has no minus: a hyphen belongs to the name.
      .replace(/\.(\w+(?:-\w+)+)/g, "['$1']");
    return new Function(...Object.keys(context), `return (${script});`)(...Object.values(context));
  };
  const fill = (text: unknown) => String(text).replace(/\$\{\{(.+?)\}\}/g, (_, expression) => evaluate(expression));
  return {
    fill,
    /** The value itself, where a text is one expression. */
    valueOf(text: unknown) {
      const expression = /^\$\{\{((?:(?!\}\}).)+)\}\}$/.exec(String(text))?.[1];
      return expression ? evaluate(expression) : typeof text === 'string' ? fill(text) : text;
    },
    holds(text = 'success()') {
      const condition = String(text).replace(/^\$\{\{(.+)\}\}$/, '$1');
      const asksForResult = /\b(success|failure|cancelled|always)\(\)/.test(condition);
      return Boolean(evaluate(asksForResult ? condition : `success() && (${condition})`));
    },
  };
}

/** The values of `matrix` on each machine that a job starts. */
function machinesOf({ strategy }: Job, { valueOf }: ReturnType<typeof reader>): Record<string, unknown>[] {
  if (!strategy) return [{}];
  expect(['fail-fast', 'max-parallel', 'matrix']).toEqual(expect.arrayContaining(Object.keys(strategy)));
  let machines: Record<string, unknown>[] = [{}];
  for (const [name, given] of Object.entries(valueOf(strategy.matrix) as object)) {
    const values = valueOf(given) as unknown[];
    // These two change the list in ways that are not played here.
    expect(['include', 'exclude']).not.toContain(name);
    expect(values).toEqual(expect.any(Array));
    machines = machines.flatMap((machine) => values.map((value) => ({ ...machine, [name]: value })));
  }
  return machines;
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

/** Plays a checkout. A run that is started again keeps its first commit, whatever happened to `main` since. */
function takeFiles({ ref = '', 'fetch-depth': depth = 1 }: Record<string, unknown>, { startedFrom, mainLater }: World) {
  let files = [startedFrom, main!, mainLater, tree].find((files) => files && ref === files.slice(0, 40));
  if (ref === '') files = startedFrom;
  if (ref === 'main') {
    files = main!;
    main = mainLater || main;
  }
  if (!files) return false;
  writeFileSync(join(folder, 'checkout'), `${files} ${depth}\n`);
  return true;
}

/** What a run leaves for "Re-run failed jobs". */
interface Attempt {
  jobs: Record<string, JobResult>;
  world: World;
}

/** Runs the jobs of a workflow as GitHub does, one after the other, in the prepared folder. A job in `ended` does not run: it has that result. */
export function runWorkflow(workflow: any, changes: Partial<World> = {}, ended: Record<string, Outcome> = {}) {
  // Settings for all jobs, such as `env`, are not played here, and could give each of them a key.
  expect(['name', 'on', 'permissions', 'concurrency', 'jobs']).toEqual(expect.arrayContaining(Object.keys(workflow)));
  const world = prepare(changes);
  if (world.change !== lastChange) {
    repository = checkOut(world.change);
    lastChange = world.change;
  }
  answers.REPOSITORY = repository!;
  return play(workflow, world, ended);
}

/** "Re-run failed jobs" on the page of a run: these and all that need them run again, the others keep their results. */
export function runFailedAgain(workflow: any, { attempt }: { attempt: Attempt }, changes: Partial<World> = {}) {
  const world: World = { ...attempt.world, fails: '', ...changes };
  main = world.main;
  if (changes.online) {
    writeFileSync(join(folder, 'online'), changes.online);
    writeFileSync(join(folder, 'message'), '73');
    writeFileSync(join(folder, 'site-online'), siteOf(world, changes.online));
  }
  for (const name of records) writeFileSync(join(folder, name), '');
  answers.FAILS = world.fails;
  return play(workflow, world, {}, attempt);
}

const siteOf = ({ versions }: World, id: string) => {
  const { annotations } = (versions as ReturnType<typeof version>[]).find((version) => version.id === id)!;
  return `${annotations['workers/tag']} ${annotations['workers/message'].split(' ')[0]}\n`;
};

/** What a called workflow gets from its caller. */
interface Call {
  prefix: string;
  inputs: Record<string, unknown>;
  secrets: Record<string, string>;
  /** Whether all its jobs run, also those that passed in the attempt before. */
  isNew: boolean;
}

function play(workflow: any, world: World, ended: Record<string, Outcome>, before?: Attempt) {
  const { releaseInBuild, listed, listsNone, startedFrom, allMachines } = world;
  const github = { token: 'token', repository: 'Tsadoq/histoire.vda.it', ref: `refs/heads/${world.branch}`, sha: startedFrom.slice(0, 40) };
  const attempt: Attempt = { jobs: { ...before?.jobs }, world };
  const { jobs } = attempt;
  let printed = '';
  let errors = '';
  const machinesSoFar: { name: string; conclusion: Outcome | null }[] = [];
  /** Puts a machine on GitHub's list, where it has no conclusion while it runs. */
  function list(name: string, conclusion: Outcome | null) {
    const ended = machinesSoFar.filter((machine) => machine.conclusion);
    machinesSoFar.splice(0, Infinity, ...ended, { name, conclusion: conclusion && (listed[name] ?? conclusion) });
    writeFileSync(join(folder, 'machines.json'), JSON.stringify(listsNone ? [] : machinesSoFar));
  }

  const secrets = { CLOUDFLARE_ACCOUNT_ID: 'account', CLOUDFLARE_API_TOKEN: 'key', GITHUB_TOKEN: 'token' };
  const results = runJobs(workflow, { prefix: '', inputs: outputs(), secrets, isNew: !before });

  /** Returns the result of each job, by its name without the prefix. */
  function runJobs(workflow: any, call: Call): Record<string, JobResult> {
    const own: Record<string, JobResult> = {};
    const running = new Set<string>();
    const needsOf = (name: string): string[] => [workflow.jobs[name].needs ?? []].flat();
    const allBefore = (name: string): string[] => needsOf(name).flatMap((needed) => [needed, ...allBefore(needed)]);

    const waiting = new Map(entriesOf(workflow));
    while (waiting.size > 0) {
      const next = [...waiting].find(([name]) => needsOf(name).every((needed) => own[needed]));
      if (!next) throw new Error(`These jobs never start: ${[...waiting.keys()]}`);
      const [name, job] = next;
      waiting.delete(name);
      const isNew = call.isNew || needsOf(name).some((needed) => running.has(needed));
      const fullName = call.prefix + name;
      if (isNew || !['success', 'skipped'].includes(jobs[fullName]!.result)) {
        running.add(name);
        const needs = Object.fromEntries(needsOf(name).map((needed) => [needed, own[needed]!]));
        // A job that was skipped or failed anywhere before counts, unless the condition of a job says otherwise.
        const values = reader({ github, needs, inputs: call.inputs }, () => allBefore(name).map((one) => own[one]!.result), world.cancelled);
        jobs[fullName] = runJob(fullName, job, needs, values, { ...call, isNew });
      }
      own[name] = jobs[fullName]!;
    }
    return own;
  }

  function runJob(name: string, job: Job, needs: Record<string, JobResult>, values: ReturnType<typeof reader>, call: Call): JobResult {
    // Whatever this function does not know could change what GitHub does.
    const known = job.uses
      ? ['name', 'needs', 'if', 'permissions', 'uses', 'with', 'secrets']
      : ['name', 'needs', 'if', 'permissions', 'strategy', 'outputs', 'runs-on', 'timeout-minutes', 'steps'];
    expect(known).toEqual(expect.arrayContaining(Object.keys(job)));
    const shownName = `${name.slice(0, name.lastIndexOf('/') + 1)}${name.includes('/') ? ' ' : ''}${job.name ?? name.split(' / ').at(-1)}`;
    if (ended[name] || !values.holds(job.if)) {
      const result = ended[name] ?? 'skipped';
      list(shownName, result);
      return { result, outputs: outputs() };
    }
    if (job.uses) return runCalled(name, job, values, call);

    const all = machinesOf(job, values);
    const machines = [...all.entries()].filter(([index]) => allMachines || index === 0 || index === all.length - 1);
    const done: JobResult[] = [];
    for (const [index, matrix] of machines) {
      const strategy = { 'job-index': index, 'job-total': all.length };
      const shown = Object.values(matrix).join(', ');
      // GitHub lists the name that a job shows, and adds the values of `matrix` to one that does not use them.
      const listedName = job.name?.includes('${{')
        ? reader({ github, needs, matrix, strategy, inputs: call.inputs }).fill(shownName)
        : `${shownName}${shown && ` (${shown})`}`;
      if (job.strategy?.['fail-fast'] !== false && done.some(({ result }) => result === 'failure')) {
        list(listedName, 'cancelled');
        continue;
      }
      list(listedName, null);
      done.push(runSteps(`${name.replace(' / ', '-')}-${index}`, job, needs, { matrix, strategy, inputs: call.inputs, secrets: call.secrets }));
      list(listedName, done.at(-1)!.result);
    }
    return { result: worstOf(done) ?? 'success', outputs: done.at(-1)!.outputs };
  }

  function runCalled(name: string, job: Job, { valueOf }: ReturnType<typeof reader>, call: Call): JobResult {
    const called = calledBy(job);
    const { inputs: known = {}, outputs: shared } = called.on.workflow_call ?? {};
    expect(Object.keys(known)).toEqual(expect.arrayContaining(Object.keys(job.with ?? {})));
    const inputs = Object.fromEntries(
      Object.entries<any>(known).map(([input, { type, default: usual, required }]) => {
        const given = job.with?.[input];
        if (required) expect(given, `${name} does not say ${input}`).toBeDefined();
        const value = valueOf(given ?? usual ?? (type === 'boolean' ? false : ''));
        if (type === 'boolean') expect(value, `${input} for ${name}`).toEqual(expect.any(Boolean));
        return [input, type === 'string' ? String(value) : value];
      }),
    );
    const { GITHUB_TOKEN } = call.secrets;
    const passed = job.secrets === 'inherit' ? call.secrets : mapValues(job.secrets, (text) => reader(call).fill(text));
    const secrets = outputs({ ...passed, GITHUB_TOKEN });
    const inner = runJobs(called, { prefix: `${name} / `, inputs: outputs(inputs), secrets, isNew: call.isNew });
    const all = Object.values(inner);
    const result = worstOf(all) ?? (all.every(({ result }) => result === 'skipped') ? 'skipped' : 'success');
    // GitHub's documentation does not say whether a called workflow that failed hands over its outputs.
    if (result !== 'success') return { result, outputs: outputs() };
    return { result, outputs: outputs(mapValues(shared, ({ value }) => reader({ jobs: inner, inputs }).fill(value))) };
  }

  function runSteps(name: string, job: Job, needs: Record<string, JobResult>, machine: object): JobResult {
    let result: Outcome = 'success';
    const steps: Record<string, { outcome: Outcome; conclusion: Outcome; outputs: Record<string, string> }> = {};
    for (const { id } of job.steps) {
      if (id) steps[id] = { outcome: 'skipped', conclusion: 'skipped', outputs: outputs() };
    }
    const values = { steps, needs, vars: variables, github, runner: { temp: folder }, ...machine };
    const { fill, holds } = reader(values, () => [result], world.cancelled);
    // Each job gets a new machine, without what another one installed or built.
    for (const left of ['checkout', 'installed', 'uv-installed', 'public', 'dist', 'wrangler.ndjson']) {
      rmSync(join(folder, left), { recursive: true, force: true });
    }
    if (Object.keys(needs).length > 0 && releaseInBuild) answers.NEWEST_RELEASE = releaseInBuild;
    // At the end of a job these actions fail when the tool left nothing to keep for the next run.
    const keeps: string[] = [];
    const callsBefore = linesOfFile('calls').length;

    for (const [index, step] of job.steps.entries()) {
      expect(['name', 'id', 'if', 'uses', 'with', 'env', 'run']).toEqual(expect.arrayContaining(Object.keys(step)));
      if (!holds(step.if)) continue;

      let outcome: Outcome = 'success';
      const action = step.uses?.split('@')[0];
      const options = mapValues(step.with, fill);
      if (action === 'astral-sh/setup-uv') {
        writeFileSync(join(folder, 'uv-installed'), '');
        keeps.push('uv ');
      }
      if (action === 'actions/setup-node' && options.cache) keeps.push('npm ci');
      if (action === 'actions/checkout' && !takeFiles(options, world)) outcome = 'failure';
      const artifact = /^actions\/(upload|download)-artifact$/.exec(action ?? '')?.[1];
      if (artifact && !handOver(artifact, options)) outcome = 'failure';
      const output = join(folder, `output-${name}-${index}`);
      if (step.run) {
        const { status, stdout, stderr } = start('bash', ['-e', '-c', fill(step.run)], {
          ...mapValues(step.env, fill),
          GITHUB_OUTPUT: output,
          GITHUB_RUN_ID: '72',
          GITHUB_RUN_ATTEMPT: before ? '3' : '2',
        });
        printed += stdout;
        errors += stderr;
        if (status !== 0) outcome = 'failure';
      }
      if (outcome !== 'success' && result === 'success') result = outcome;
      if (step.id) {
        const lines = existsSync(output) ? readFileSync(output, 'utf8').split('\n').filter(Boolean) : [];
        const values = Object.fromEntries(lines.map((line) => line.split(/=(.*)/s).slice(0, 2)));
        steps[step.id] = { outcome, conclusion: outcome, outputs: outputs(values) };
      }
    }

    const called = linesOfFile('calls').slice(callsBefore);
    for (const tool of keeps) {
      if (result === 'success' && !called.some((line) => line.split('\t')[2]!.startsWith(tool))) {
        errors += `${name}: ${tool} was prepared and never used\n`;
        result = 'failure';
      }
    }
    return { result, outputs: outputs(mapValues(job.outputs, fill)) };
  }

  function linesOfFile(name: string) {
    return readFileSync(join(folder, name), 'utf8').split('\n').filter(Boolean);
  }
  const calls = linesOfFile('calls').map((line) => {
    const [, second, key, command] = /^(\d+)\t(.*?)\t(.*)$/.exec(line)!;
    return { second: Number(second), key: key === 'key', command: command! };
  });
  const { branches, pullRequests }: GitHub = JSON.parse(readFileSync(join(folder, 'github.json'), 'utf8'));
  return {
    result: worstOf(Object.values(results)) ?? 'success',
    jobs,
    attempt,
    // What each start of the end-to-end tests or the look on the real site had before it.
    onSite: linesOfFile('on-site').map((line) => JSON.parse(line) as Record<string, string>),
    // The release that each start of the browser tests had in its data.
    testedReleases: linesOfFile('tested-releases'),
    // Each build has its own number.
    testedBuilds: linesOfFile('tested-builds'),
    uploadedBuild: readFileSync(join(folder, 'uploaded-build'), 'utf8').trim(),
    printed,
    errors,
    branches,
    pullRequests,
    calls,
    // Without the commands that only prepare, read or wait.
    commands: calls
      .map(({ command }) => command.replace(/^curl .*(https:\S+).*/, 'curl $1'))
      .filter((command) => !/^(git |gh |sleep |date |node (?!scripts\/inspect)|curl https:\/\/(histoire\.vda\.it|github\.com)|npx wrangler .*--json)/.test(command)),
    online: readFileSync(join(folder, 'online'), 'utf8').trim(),
  };
}

const worstOf = (all: JobResult[]) =>
  (['cancelled', 'failure'] as const).find((result) => all.some((one) => one.result === result));
