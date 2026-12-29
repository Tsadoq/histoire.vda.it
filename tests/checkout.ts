import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

/** Without the variables that a git hook sets: they lead every git command to the repository of the hook. */
export const plainEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
  // Without the personal settings, such as signed commits.
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  // Nothing that git tidies up in the background may meet the next command.
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
};

/** Changes files of a pull request; the names start at the root of the repository. */
export interface Editor {
  /** Adds a line at the end; makes the file when there is none. */
  touch(name: string): void;
  move(from: string, to: string): void;
  /** Gives the text at `path`, such as `credits.intro`, new words in each language. */
  reword(path: string): void;
  /** Adds a group of texts at `path`, in each language. */
  addTexts(path: string): void;
}

function editorOf(folder: string): Editor {
  const write = (name: string, content: string | Buffer) => {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  };
  /** Changes the texts of a language: `edit` gets the group that holds the last part of `path`, and that part. */
  const editTexts = (language: string, path: string, edit: (group: any, key: string) => void) => {
    const name = `src/texts/${language}.json`;
    const texts = JSON.parse(readFileSync(join(folder, name), 'utf8'));
    const keys = path.split('.');
    const last = keys.pop()!;
    edit(keys.reduce((group, key) => group[key], texts), last);
    write(name, `${JSON.stringify(texts, null, 2)}\n`);
  };
  return {
    touch(name) {
      if (existsSync(join(folder, name))) appendFileSync(join(folder, name), '\n');
      else write(name, 'new\n');
    },
    move(from, to) {
      write(to, readFileSync(join(folder, from)));
      rmSync(join(folder, from));
    },
    reword(path) {
      for (const language of ['it', 'fr', 'en']) {
        editTexts(language, path, (group, key) => {
          if (typeof group[key] !== 'string') throw new Error(`${path} is no text`);
          group[key] += ' (new)';
        });
      }
    },
    addTexts(path) {
      for (const language of ['it', 'fr', 'en']) editTexts(language, path, (group, key) => (group[key] = { title: 'New' }));
    },
  };
}

const git = (cwd: string, ...options: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...options], {
    cwd,
    env: plainEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

let repository: { folder: string; site: string; target: string } | undefined;

/** The sources of the pages in one commit, and a later commit of the target branch. Made once for each process. */
function prepare() {
  const folder = mkdtempSync(join(tmpdir(), 'checkout-'));
  cpSync(join(root, 'src'), join(folder, 'src'), { recursive: true });
  git(folder, 'init', '--quiet', '--initial-branch=main');
  const site = commit(folder, 'Site');
  editorOf(folder).touch('src/components/FromTheTarget.astro');
  const target = commit(folder, 'Work of somebody else');
  git(folder, 'switch', '--quiet', '--detach');
  git(folder, 'branch', '--quiet', '-D', 'main');
  return { folder, site, target };
}

function commit(folder: string, message: string): string {
  git(folder, 'add', '--all');
  git(folder, 'commit', '--quiet', '-m', message);
  return git(folder, 'rev-parse', 'HEAD').trim();
}

/**
 * Makes a pull request with this change to the site, and returns a folder like the one that GitHub's checkout with
 * `fetch-depth: 2` leaves: the merge with the target branch and the two commits before it, but no branch.
 * The next call uses the same folder again.
 */
export function checkOut(change: (editor: Editor) => void): string {
  const { folder, site, target } = (repository ??= prepare());
  // Here git keeps the commits at which a history of limited depth ends.
  const ends = join(folder, '.git/shallow');
  rmSync(ends, { force: true });

  git(folder, 'switch', '--quiet', '--detach', site);
  change(editorOf(folder));
  const changed = commit(folder, 'Change');
  git(folder, 'switch', '--quiet', '--detach', target);
  git(folder, 'merge', '--quiet', '--no-ff', '-m', 'Merge', changed);
  writeFileSync(ends, `${target}\n${changed}\n`);
  return folder;
}

/** To call once at the end. */
export function removeCheckout() {
  if (repository) rmSync(repository.folder, { recursive: true });
  repository = undefined;
}
