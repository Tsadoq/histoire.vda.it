/**
 * Says how the site gets the checked-out files with the newest dataset release:
 * `answer=switch` to a stored version that passed its tests, or `answer=build`.
 */
import { execFileSync } from 'node:child_process';
import { tree } from '../src/stamp.ts';

const read = (command: string, ...options: string[]) =>
  JSON.parse(execFileSync(command, options, { encoding: 'utf8' }));

/** Whether the run that uploaded a version passed. One that cannot be read counts as failed: then main is built again. */
function passed(run: string | undefined) {
  try {
    return read('gh', 'api', `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${run}`).conclusion === 'success';
  } catch {
    return false;
  }
}

const release = read('gh', 'api', 'repos/Tsadoq/aosta-valley-toponyms/releases/latest').tag_name.replace(/^v/, '');
const before: string = read('npx', 'wrangler', 'deployments', 'status', '--json').versions[0].version_id;
const versions: { id: string; annotations?: Record<string, string> }[] = read(
  'npx',
  'wrangler',
  'versions',
  'list',
  '--json',
);

const tested = versions.findLast(({ annotations }) => {
  // Both are written by upload.sh.
  const [builtWith, run] = annotations?.['workers/message']?.split(' ') ?? [];
  return annotations?.['workers/tag'] === tree && builtWith === release && passed(run);
});

const answer = tested ? { answer: 'switch', version: tested.id } : { answer: 'build' };
for (const [name, value] of Object.entries({ ...answer, release, before })) console.log(`${name}=${value}`);
