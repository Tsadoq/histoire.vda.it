import type { Page, Request } from '@playwright/test';

const limit = 500_000;

/**
 * Opens a page and returns what it downloads before anyone scrolls, largest first. Throws when that is too much.
 * `open` leads to the page; without it the address is typed in. What was asked for before does not count.
 */
export async function checkWeight(
  page: Page,
  address: string,
  open: () => Promise<unknown> = () => page.goto(address),
): Promise<{ address: string; bytes: number }[]> {
  const finished: Request[] = [];
  const underWay = new Set<Request>();
  let quietSince = Date.now();
  page.on('request', (request) => {
    underWay.add(request);
    quietSince = Date.now();
  });
  page.on('requestfailed', (request) => {
    if (underWay.delete(request)) quietSince = Date.now();
  });
  page.on('requestfinished', (request) => {
    if (!underWay.delete(request)) return;
    quietSince = Date.now();
    // Made in the page from what has already come: WebKit lists it with a size of its own.
    if (!request.url().startsWith('blob:')) finished.push(request);
  });

  await open();
  while (underWay.size > 0 || Date.now() - quietSince < 2000) {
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
