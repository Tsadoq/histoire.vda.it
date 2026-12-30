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

test.skip(({ browserName, viewport }) => browserName !== 'chromium' || viewport!.width < 500, 'these tests open no browser');

test('every page is built from the checked-out commit', async ({ request }) => {
  for (const address of languages.flatMap((language) => [...paths, '404.html'].map((path) => `/${language}/${path}`))) {
    const response = await request.get(address);
    expect(response.status(), address).toBe(200);
    expect(/<meta name="git-tree" content="([^"]*)"/.exec(await response.text())?.[1], address).toMatch(stamp);
    // Search engines have to skip a test address and find the real site. A component test checks the rule on the local build.
    if (onTestAddress) expect(response.headers()['x-robots-tag'], address).toBe('noindex');
    if (onRealSite) expect(response.headers(), address).not.toHaveProperty('x-robots-tag');
  }
});

test('the site names its dataset release', async ({ request }) => {
  const { release } = await (await request.get('/data/release.json')).json();
  expect(release).toMatch(/^\d+\.\d+\.\d+$/);
});
