import { expect, test } from 'vitest';
import worker from '../../worker/index';

/** Asks for `path` with the languages of a browser. The 404 page of a language holds only its own address. */
const ask = (path: string, acceptLanguage?: string) =>
  worker.fetch(
    new Request(`https://site.test${path}`, { headers: acceptLanguage ? { 'Accept-Language': acceptLanguage } : {} }),
    { ASSETS: { fetch: async (url) => new Response(url.pathname) } },
  );

test.each([
  ['fr-CH,it;q=0.8', 'fr'],
  ['it;q=0.5,fr;q=0.9', 'fr'],
  ['de,it;q=0.5', 'it'],
  [undefined, 'en'],
  // As a browser writes it, with spaces and a wildcard.
  ['de-CH, de;q=0.9, it-CH;q=0.8, fr;q=0.7, *;q=0.5', 'it'],
  ['IT-ch', 'it'],
  // q=0 means "not this one".
  ['de,fr;q=0', 'en'],
  // Francoprovençal, spoken in the valley, is not a form of French.
  ['frp,it;q=0.9', 'it'],
])('the languages %s lead to the pages in %s', async (acceptLanguage, language) => {
  const home = await ask('/', acceptLanguage);
  expect(home.status).toBe(302);
  expect(home.headers.get('Location')).toBe(`/${language}/`);

  const unknown = await ask('/xyz/', acceptLanguage);
  expect(unknown.status).toBe(404);
  expect(await unknown.text()).toBe(`/${language}/404`);
});
