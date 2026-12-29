import type { Page, Request } from '@playwright/test';

const limit = 500_000;

/** Opens a page and returns what it downloads before anyone scrolls, largest first. Throws when that is too much. */
export async function checkWeight(page: Page, address: string): Promise<{ address: string; bytes: number }[]> {
  const finished: Request[] = [];
  let underWay = 0;
  let quietSince = Date.now();
  const count = (change: number) => {
    underWay += change;
    quietSince = Date.now();
  };
  page.on('request', () => count(1));
  page.on('requestfailed', () => count(-1));
  page.on('requestfinished', (request) => {
    count(-1);
    finished.push(request);
  });

  await page.goto(address);
  while (underWay > 0 || Date.now() - quietSince < 2000) {
    await page.waitForTimeout(100);
    const asked = Date.now();
    await page.evaluate(() => {});
    // A page that was busy may only now get to its next request.
    if (Date.now() - asked > 500) quietSince = Date.now();
  }

  const files = await Promise.all(
    finished.map(async (request) => {
      const { responseHeadersSize, responseBodySize } = await request.sizes();
      return { address: request.url(), bytes: responseHeadersSize + responseBodySize };
    }),
  );
  files.sort((a, b) => b.bytes - a.bytes);

  const total = files.reduce((sum, { bytes }) => sum + bytes, 0);
  if (total > limit) {
    const list = files.map((file) => `${file.bytes} ${file.address}`).join('\n');
    throw new Error(`${address} downloads ${total} bytes, more than ${limit}:\n${list}`);
  }
  return files;
}
