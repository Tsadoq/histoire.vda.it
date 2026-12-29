import { createServer, type AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { checkWeight } from '../weight';

test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium tells the bytes on the wire');
test.skip(({ viewport }) => viewport!.width < 500, 'the check does the same at every size');

/** A whole answer as it goes over the wire, so that its length is what the browser downloads. */
function answer(type: string, body: string | Buffer, { status = '200 OK', header = '' } = {}) {
  const head = [`HTTP/1.1 ${status}`, `Content-Type: ${type}`, `Content-Length: ${Buffer.byteLength(body)}`, 'Connection: close'];
  if (header) head.push(header);
  return Buffer.concat([Buffer.from(`${head.join('\r\n')}\r\n\r\n`), Buffer.from(body)]);
}

const html = (body: string) => answer('text/html', `<!doctype html><title>Test</title>${body}`);
const text = (length: number) => answer('text/plain', 'x'.repeat(length));

function picture(length: number) {
  const [start, end] = ['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><!--', '--></svg>'];
  return answer('image/svg+xml', start + 'x'.repeat(length - start.length - end.length) + end);
}

let stop = () => {};
test.afterEach(() => stop());

/** Serves the answers until the test ends; for any other address it closes the connection. */
async function serve(answers: Record<string, Buffer>, delays: Record<string, number> = {}) {
  const server = createServer((socket) => {
    // The browser may drop a connection that it opened ahead and did not need.
    socket.on('error', () => {});
    socket.once('data', (request) => {
      const path = request.toString().split(' ')[1]!;
      const file = answers[path];
      if (file) setTimeout(() => socket.end(file), delays[path] ?? 0);
      else socket.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  stop = () => server.close();
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

test('a page with a 600 KB picture fails, and the picture leads the list of its files', async ({ page }) => {
  const site = await serve({
    '/page.html': html('<script src="/small.js"></script><img src="/valley.svg">'),
    '/small.js': answer('text/javascript', `//${'x'.repeat(20_000)}`),
    '/valley.svg': picture(600_000),
  });

  await expect(checkWeight(page, `${site}/page.html`)).rejects.toThrow(
    /\b600\d{3} \S+\/valley\.svg\n.*\b20\d{3} \S+\/small\.js\n.*\b\d{3} \S+\/page\.html/,
  );
});

for (const [title, above] of [['a page at the limit passes', 0], ['a page one byte above the limit fails', 1]] as const) {
  test(title, async ({ page }) => {
    const files = {
      '/': answer('text/plain', '', { status: '302 Found', header: 'Location: /page.html' }),
      '/page.html': html(`
        <img src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg"><!--${'x'.repeat(5000)}--></svg>`)}">
        <img src="/connection-lost.svg">
        <img src="/moved.svg">
        <script>fetch('/packed.txt').then((file) => file.text())</script>`),
      '/moved.svg': answer('text/plain', '', { status: '302 Found', header: 'Location: /valley.svg' }),
      '/packed.txt': answer('text/plain', gzipSync('x'.repeat(600_000)), { header: 'Content-Encoding: gzip' }),
    };
    const rest = Object.values(files).reduce((sum, file) => sum + file.length, 0);
    const headers = picture(400_000).length - 400_000;
    const site = await serve({ ...files, '/valley.svg': picture(500_000 + above - rest - headers) });

    const check = checkWeight(page, `${site}/`);
    if (above) await expect(check).rejects.toThrow('valley.svg');
    else await check;
  });
}

test('a file counts that the page asks for late', async ({ page }) => {
  const site = await serve(
    {
      '/page.html': html(`<script type="module">
        await (await fetch('/slow.txt')).text();
        // The page is busy, as when it builds the map on a slow machine.
        for (const start = performance.now(); performance.now() - start < 2500; );
        // Longer than the half second without a request that Playwright calls idle.
        await new Promise((resume) => setTimeout(resume, 700));
        document.body.append(Object.assign(new Image(), { src: '/late.svg' }));
      </script>`),
      '/slow.txt': text(10),
      '/late.svg': picture(600_000),
    },
    { '/slow.txt': 3000 },
  );

  await expect(checkWeight(page, `${site}/page.html`)).rejects.toThrow('late.svg');
});
