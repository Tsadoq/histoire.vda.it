import { execFileSync } from 'node:child_process';

/** The JSON that a command prints. */
export const read = (command: string, ...options: string[]) =>
  // A dataset release is larger than the output that Node takes by default.
  JSON.parse(execFileSync(command, options, { encoding: 'utf8', maxBuffer: Infinity }));

export const dataset = 'Tsadoq/aosta-valley-toponyms';
export const newestRelease = (): string =>
  read('gh', 'api', `repos/${dataset}/releases/latest`).tag_name.replace(/^v/, '');
