/**
 * Says how the site gets the checked-out files with the newest dataset release:
 * `answer=switch` to a stored version that passed its tests, or `answer=build`. Also names what is online until then.
 */
import { tree } from '../src/stamp.ts';
import { newestRelease, read } from './read.ts';

/** Whether the run that uploaded a version passed. One that cannot be read counts as failed: then main is built again. */
function passed(run: string | undefined) {
  try {
    return read('gh', 'api', `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${run}`).conclusion === 'success';
  } catch {
    return false;
  }
}

const release = newestRelease();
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

// Not from the list, which ends after ten versions. One that was put online by hand can have no tag.
const treeBefore = read('npx', 'wrangler', 'versions', 'view', before, '--json').annotations?.['workers/tag'] ?? '';

const answer = tested ? { answer: 'switch', version: tested.id } : { answer: 'build' };
for (const [name, value] of Object.entries({ ...answer, release, before, tree_before: treeBefore })) console.log(`${name}=${value}`);
