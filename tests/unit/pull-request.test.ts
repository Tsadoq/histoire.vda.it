import { expect, test } from 'vitest';
import { mergedPullRequest, pullRequest, runWorkflow, tree } from './stand-ins';

const address = mergedPullRequest.previewUrl;

// Compared as a whole: GitHub stops at the first step that fails, unless a key such as `if` or
// `continue-on-error` says otherwise, and a key such as `env` could hand the secrets to every step.
test('each level starts only after the one before it, and only the upload gets the secrets', () => {
  const env = { SITE_URL: '${{ steps.upload.outputs.url }}' };

  expect(pullRequest).toEqual({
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
            run: 'bash scripts/upload.sh',
          },
          { run: 'npm run test:smoke', env },
          { run: 'npm run test:e2e', env },
        ],
      },
    },
  });
});

test('the version carries its tree, its dataset release and its run, and its address goes to the next steps', () => {
  const { result, calls, commands } = runWorkflow(pullRequest);
  const all = calls.map(({ command }) => command);

  expect(result).toBe('success');
  expect(all).toContain(`npx wrangler versions upload --tag ${tree} --message 1.2.0 72/attempts/2`);
  // Without these three options curl stops at the first 404 of a new address.
  expect(all.find((command) => command.startsWith('curl '))?.split(' ')).toEqual(
    expect.arrayContaining(['--fail', '--retry', '--retry-all-errors', `${address}/it/`]),
  );
  expect(commands.slice(-2)).toEqual([`npm run test:smoke @ ${address}`, `npm run test:e2e @ ${address}`]);
});

// Without an address in SITE_URL the browser tests would pass on a local build.
test('an upload that gives no address stops the pull request', () => {
  const { result, commands } = runWorkflow(pullRequest, { previewUrl: '' });

  expect(result).toBe('failure');
  expect(commands.at(-1)).toContain('versions upload');
});

// GitHub leaves the secrets empty for a pull request from a fork.
test('a pull request from a fork is stopped before the upload and says why', () => {
  const { result, commands, printed } = runWorkflow(pullRequest, { token: '' });

  expect(result).toBe('failure');
  expect(commands.at(-1)).toBe('npm run test:component');
  expect(printed).toMatch(/^::error::.*fork/m);
});
