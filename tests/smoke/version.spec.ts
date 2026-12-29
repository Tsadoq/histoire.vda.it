import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { languages } from '../../src/languages';
import { paths } from '../pages';

const siteUrl = process.env.SITE_URL;
const onTestAddress = !!siteUrl && new URL(siteUrl).hostname.endsWith('.workers.dev');
const onRealSite = !!siteUrl && new URL(siteUrl).hostname === 'histoire.vda.it';
const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
// Only a local build may hold changes without a commit.
const stamp = new RegExp(`^${tree}${siteUrl ? '' : '(-dirty)?'}$`);

for (const language of languages) {
  for (const path of [...paths, '404.html']) {
    test(`/${language}/${path} is built from the checked-out commit`, async ({ request }) => {
      const response = await request.get(`/${language}/${path}`);
      expect(response.status()).toBe(200);
      expect(/<meta name="git-tree" content="([^"]*)"/.exec(await response.text())?.[1]).toMatch(stamp);
      // Search engines have to skip a test address and find the real site. A component test checks the rule on the local build.
      if (onTestAddress) expect(response.headers()['x-robots-tag']).toBe('noindex');
      if (onRealSite) expect(response.headers()).not.toHaveProperty('x-robots-tag');
    });
  }
}

test('the site names its dataset release', async ({ request }) => {
  const { release } = await (await request.get('/data/release.json')).json();
  expect(release).toMatch(/^\d+\.\d+\.\d+$/);
});
