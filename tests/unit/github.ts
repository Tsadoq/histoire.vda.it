/**
 * Plays `gh api` for the branches, the pull requests and `data/accepted-drops.txt` of this repository.
 * What it knows stands in `github.json`; anything it was not taught fails.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

export interface PullRequest {
  number: number;
  state: 'open' | 'closed';
  title: string;
  body: string;
  base: string;
  /** The branch, with the account before it: a fork can have a branch of the same name. */
  head: string;
}

export interface GitHub {
  /** The content of `data/accepted-drops.txt` on each branch. */
  branches: Record<string, string>;
  /** The oldest first. */
  pullRequests: PullRequest[];
  /** The repository's setting "Allow GitHub Actions to create and approve pull requests". */
  mayOpen: boolean;
  /** What gh prints in place of the list of pull requests, and the exit code it ends with. */
  brokenList?: { text: string; exitCode: number };
}

const repository = process.env.GITHUB_REPOSITORY!;
const owner = repository.split('/')[0];
const file = 'data/accepted-drops.txt';
/** Each known request with its known fields. */
const known: Record<string, string[]> = {
  'GET git/ref/heads/main': [],
  'POST git/refs': ['ref', 'sha'],
  [`GET contents/${file}`]: ['ref'],
  [`PUT contents/${file}`]: ['branch', 'sha', 'message', 'content'],
  'GET pulls': ['state', 'base', 'head'],
  'POST pulls': ['title', 'body', 'base', 'head'],
};

const hash = (text: string) => createHash('sha1').update(text).digest('hex');
const commitOf = (content: string) => hash(`commit ${content}`);

function refuse(status: number, message: string): never {
  // As gh does: the answer on one stream, the reason on the other.
  console.log(JSON.stringify({ message, status: String(status) }));
  console.error(`gh: ${message} (HTTP ${status})`);
  process.exit(1);
}

/** Reads `gh api <path> --method <method> --raw-field <name>=<value> …`. */
function readRequest([address, option, method, ...fields]: string[]) {
  const prefix = `repos/${repository}/`;
  if (!address!.startsWith(prefix) || option !== '--method') throw new Error(`gh api ${address} ${option} is not known here`);
  const values: Record<string, string> = {};
  for (let index = 0; index < fields.length; index += 2) {
    if (fields[index] !== '--raw-field') throw new Error(`gh api ${fields[index]} is not known here`);
    const [, name, value] = fields[index + 1]!.match(/^(.+?)=(.*)$/s)!;
    values[name!] = value!;
  }
  const request = `${method} ${address!.slice(prefix.length)}`;
  const unknown = Object.keys(values).filter((name) => !known[request]?.includes(name));
  if (!known[request] || unknown.length > 0) throw new Error(`gh api ${request} ${unknown} is not known here`);
  return { request, values };
}

function answer(github: GitHub, { request, values }: ReturnType<typeof readRequest>): unknown {
  const { branches, pullRequests } = github;
  const contentOn = (branch: string) => branches[branch] ?? refuse(404, 'Not Found');
  const show = ({ number }: PullRequest) => ({ html_url: `https://github.com/${repository}/pull/${number}` });

  switch (request) {
    case 'GET git/ref/heads/main':
      return { object: { sha: commitOf(contentOn('main')) } };
    case 'POST git/refs': {
      const branch = values.ref?.match(/^refs\/heads\/(.+)$/)?.[1] ?? refuse(422, 'Reference name is not valid');
      if (branch in branches) refuse(422, 'Reference already exists');
      branches[branch] =
        Object.values(branches).find((content) => commitOf(content) === values.sha) ?? refuse(422, 'Object does not exist');
      return {};
    }
    case `GET contents/${file}`: {
      const content = contentOn(values.ref ?? 'main');
      const lines = Buffer.from(content).toString('base64').replace(/.{60}/g, '$&\n');
      return { sha: hash(content), content: lines };
    }
    case `PUT contents/${file}`: {
      const branch = values.branch ?? 'main';
      if (!values.message) refuse(422, 'Invalid request. "message" wasn\'t supplied.');
      if (values.sha !== hash(contentOn(branch))) refuse(409, `${file} does not match ${values.sha}`);
      branches[branch] = Buffer.from(values.content!, 'base64').toString();
      return {};
    }
    case 'GET pulls': {
      if (github.brokenList) {
        console.log(github.brokenList.text);
        process.exit(github.brokenList.exitCode);
      }
      const { state = 'open', base, head } = values;
      return pullRequests
        .filter((one) => state === 'all' || one.state === state)
        .filter((one) => !base || one.base === base)
        // GitHub ignores a branch without its account.
        .filter((one) => !head?.includes(':') || one.head === head)
        .slice(-30)
        .reverse()
        .map(show);
    }
    case 'POST pulls': {
      if (!github.mayOpen) refuse(403, 'GitHub Actions is not permitted to create or approve pull requests.');
      const { title, body = '', base } = values;
      const branch = values.head ?? '';
      if (!title || !base || !(base in branches) || !(branch in branches)) refuse(422, 'Validation Failed');
      if (branches[branch] === branches[base]) refuse(422, `No commits between ${base} and ${branch}`);
      const head = `${owner}:${branch}`;
      if (pullRequests.some((one) => one.state === 'open' && one.head === head && one.base === base)) {
        refuse(422, `A pull request already exists for ${head}.`);
      }
      const number = Math.max(0, ...pullRequests.map((one) => one.number)) + 1;
      const opened: PullRequest = { number, state: 'open', title, body, base, head };
      pullRequests.push(opened);
      return show(opened);
    }
  }
}

const github: GitHub = JSON.parse(readFileSync('github.json', 'utf8'));
const answered = answer(github, readRequest(process.argv.slice(2)));
writeFileSync('github.json', JSON.stringify(github));
console.log(JSON.stringify(answered));
