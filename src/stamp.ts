import { execFileSync } from 'node:child_process';

/** The hash of the files in `folder` as git knows them: the same for every commit with these files. */
export function treeOf(folder: string) {
  const git = (...options: string[]) =>
    execFileSync('git', options, {
      cwd: folder,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();

  try {
    const tree = git('rev-parse', 'HEAD^{tree}');
    return git('status', '--porcelain') ? `${tree}-dirty` : tree;
  } catch {
    // The site also builds from a downloaded archive, or without git.
    return 'unknown';
  }
}

// Once for the whole build, not once for each page.
export const tree = treeOf(process.cwd());
