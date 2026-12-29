import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { parse } from 'yaml';

const address = 'https://1a2b3c4d-histoire-vda-it.example.workers.dev';
const workflow = parse(
  readFileSync(new URL('../../.github/workflows/pull-request.yml', import.meta.url), 'utf8'),
);

// Compared as a whole: GitHub stops at the first step that fails, unless a key such as `if` or
// `continue-on-error` says otherwise, and a key such as `env` could hand the secrets to every step.
test('each level starts only after the one before it, and only the upload gets the secrets', () => {
  const env = { SITE_URL: '${{ steps.upload.outputs.url }}' };

  expect(workflow).toEqual({
    name: expect.any(String),
    // Not `pull_request_target`, which gives the secrets to forks.
    on: 'pull_request',
    permissions: { contents: 'read' },
    concurrency: expect.anything(),
    jobs: {
      test: {
        'runs-on': expect.any(String),
        'timeout-minutes': expect.any(Number),
        steps: [
          { uses: expect.stringMatching(/^actions\/checkout@/), with: { 'persist-credentials': false } },
          { uses: expect.stringMatching(/^actions\/setup-node@/), with: expect.anything() },
          { uses: expect.stringMatching(/^astral-sh\/setup-uv@/), with: expect.anything() },
          { run: 'npm ci' },
          { run: 'npx playwright install --with-deps chromium webkit' },
          { run: 'uv run data/build.py' },
          { run: 'npm run check' },
          { run: 'npm test' },
          { run: 'uv run pytest' },
          { run: 'npm run test:component' },
          {
            name: expect.any(String),
            id: 'upload',
            env: {
              CLOUDFLARE_ACCOUNT_ID: '${{ secrets.CLOUDFLARE_ACCOUNT_ID }}',
              CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
              WRANGLER_OUTPUT_FILE_PATH: '${{ runner.temp }}/wrangler.ndjson',
            },
            run: expect.any(String),
          },
          { run: 'npm run test:smoke', env },
          { run: 'npm run test:e2e', env },
        ],
      },
    },
  });
});

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'pull-request-'));
  mkdirSync(join(folder, 'bin'));
  mkdirSync(join(folder, 'public/data'), { recursive: true });
  writeFileSync(join(folder, 'public/data/release.json'), '{"release": "1.2.3", "places": 2365}\n');
  writeFileSync(join(folder, 'bin/git'), '#!/bin/bash\n[[ "$*" == "rev-parse HEAD^{tree}" ]] && echo 5e1f\n', {
    mode: 0o755,
  });
  writeFileSync(
    join(folder, 'bin/npx'),
    '#!/bin/bash\necho "$*" >> calls\necho "$ANSWER" >> "$WRANGLER_OUTPUT_FILE_PATH"\nexit "$STATUS"\n',
    { mode: 0o755 },
  );
  writeFileSync(join(folder, 'bin/curl'), '#!/bin/bash\necho "curl $*" >> calls\nexit "$CURL_STATUS"\n', {
    mode: 0o755,
  });
});

afterEach(() => rmSync(folder, { recursive: true }));

/** Runs the commands of the upload step, with stand-ins for `git`, `npx` and `curl`. */
function runUpload({ previewUrl = address, status = 0, curlStatus = 0, token = 'secret' } = {}) {
  const { run } = workflow.jobs.test.steps.find(({ id }: { id?: string }) => id === 'upload');
  const { status: exitCode, stdout } = spawnSync('bash', ['-e', '-c', run], {
    cwd: folder,
    encoding: 'utf8',
    env: {
      PATH: `${join(folder, 'bin')}:${process.env.PATH}`,
      CLOUDFLARE_API_TOKEN: token,
      WRANGLER_OUTPUT_FILE_PATH: join(folder, 'wrangler.ndjson'),
      GITHUB_OUTPUT: join(folder, 'output'),
      STATUS: String(status),
      CURL_STATUS: String(curlStatus),
      ANSWER: [
        { type: 'wrangler-session' },
        // JSON leaves the address out when the account shows none for a version.
        { type: 'version-upload', preview_url: previewUrl || undefined },
      ]
        .map((line) => JSON.stringify(line))
        .join('\n'),
    },
  });
  const read = (name: string) =>
    existsSync(join(folder, name)) ? readFileSync(join(folder, name), 'utf8') : '';
  return { exitCode, printed: stdout, calls: read('calls'), output: read('output') };
}

test('the version carries its tree and its dataset release, and its address goes to the next steps', () => {
  const run = runUpload();

  expect(run).toMatchObject({ exitCode: 0, output: `url=${address}\n` });
  const [upload, wait] = run.calls.split('\n');
  expect(upload).toBe('wrangler versions upload --tag 5e1f --message 1.2.3');
  // Without these three options curl stops at the first 404 of a new address.
  expect(wait?.split(' ')).toEqual(
    expect.arrayContaining(['curl', '--fail', '--retry', '--retry-all-errors', `${address}/it/`]),
  );
});

// Without an address in SITE_URL the browser tests would pass on a local build.
test.each([
  ['fails', { status: 1 }],
  ['gives no address', { previewUrl: '' }],
  ['gives an address that never answers', { curlStatus: 22 }],
])('an upload that %s stops the pull request', (_, answer) => {
  const run = runUpload(answer);

  expect(run.calls).not.toBe('');
  expect(run).toMatchObject({ exitCode: 1, output: '' });
});

// GitHub leaves the secrets empty for a pull request from a fork.
test('a pull request from a fork is stopped before the upload and says why', () => {
  const run = runUpload({ token: '' });

  expect(run).toMatchObject({ exitCode: 1, calls: '' });
  expect(run.printed).toMatch(/^::error::.*fork/m);
});
