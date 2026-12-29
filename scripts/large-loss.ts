/**
 * Asks whether the site may take the dataset release `RELEASE` although it loses many places:
 * opens a pull request that accepts the release and lists the missing names, once per release.
 */
import { dataset, newestRelease, read } from './read.ts';

const download = (url: string) => read('curl', '--fail', '--silent', '--show-error', '--location', url);

const repository = process.env.GITHUB_REPOSITORY!;
const api = (method: string, path: string, fields: Record<string, string> = {}) =>
  read(
    'gh',
    'api',
    `repos/${repository}/${path}`,
    '--method',
    method,
    ...Object.entries(fields).flatMap(([name, value]) => ['--raw-field', `${name}=${value}`]),
  );

const release = process.env.RELEASE!;
const newest = newestRelease();
if (newest !== release) {
  // The data step can have stopped at either of the two, and the newer one starts a run of its own.
  console.log(`Nothing to ask about release ${release}: release ${newest} came out since, and has its own run.`);
  process.exit();
}
const branch = `accept-release-${release}`;

// A closed one counts too: whoever closed it has said no.
const [asked] = api('GET', 'pulls', { state: 'all', base: 'main', head: `${repository.split('/')[0]}:${branch}` });
if (asked) {
  console.log(`The pull request for release ${release} exists already: ${asked.html_url}`);
} else {
  acceptOnBranch();
  console.log(`Opened ${api('POST', 'pulls', { base: 'main', head: branch, ...question() }).html_url}`);
}

function acceptOnBranch() {
  const { sha } = api('GET', 'git/ref/heads/main').object;
  try {
    api('POST', 'git/refs', { ref: `refs/heads/${branch}`, sha });
  } catch {
    // A run that broke off can have left the branch. If there is none, the next request fails.
  }
  const path = 'contents/data/accepted-drops.txt';
  const file = api('GET', path, { ref: branch });
  const accepted = Buffer.from(file.content, 'base64').toString().split(/\s+/).filter(Boolean);
  if (accepted.includes(release)) return;
  api('PUT', path, {
    branch,
    sha: file.sha,
    message: `Accept the loss of places in release ${release}`,
    content: Buffer.from([...accepted, release, ''].join('\n')).toString('base64'),
  });
}

function question() {
  const placesOf = (version: string): { id: string; toponym: string }[] =>
    download(`https://github.com/${dataset}/releases/download/v${version}/toponyms.json`).places;
  const online: string = download('https://histoire.vda.it/data/release.json').release;
  const before = placesOf(online);
  const after = placesOf(release);

  const kept = new Set(after.map(({ id }) => id));
  const missing = before.filter(({ id }) => !kept.has(id));
  // Nothing in a name may end the code block below, where a line of its own would read like an instruction.
  const names = missing.map(({ toponym }) => toponym.replace(/[`\s]+/g, ' ')).join('\n');

  return {
    title: `Accept release ${release} without ${missing.length} places?`,
    body: `Dataset release ${release} has ${after.length} places. The site shows release ${online} with ${before.length}. ${missing.length} of these are missing in the new release, so the site was not updated.

If the [latest stable release](https://github.com/${dataset}/releases/latest) is no longer ${release}, close this pull request: it is out of date.

**If the loss is right**

1. Press "Approve workflows to run" below.
2. Wait until the check is green.
3. Merge. The site then changes to release ${release}.

**If the loss is wrong**, close this pull request. You are not asked about release ${release} again.

Until you merge, or a newer stable release has the places again, nothing new goes online, and the checks of other pull requests fail.

The missing places:

\`\`\`
${names}
\`\`\`
`,
  };
}
