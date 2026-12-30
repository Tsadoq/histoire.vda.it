import { expect, test } from 'vitest';
import { isFromHome, type Visit } from '../../src/flight/arrival';

const origin = 'https://histoire.vda.it';
/** A click on the button of the home page. */
const click: Visit = { referrer: `${origin}/it/`, origin, navigation: 'navigate', isRestored: false };

test.each<[string, Partial<Visit>]>([
  ['the Italian home page', {}],
  ['the French home page', { referrer: `${origin}/fr/` }],
  ['the English home page', { referrer: `${origin}/en/` }],
  ['a home page whose address has more after it', { referrer: `${origin}/it/?from=mail` }],
])('a click on %s comes from home', (_, visit) => {
  expect(isFromHome({ ...click, ...visit })).toBe(true);
});

// The browser keeps the referrer of the first visit on a reload, on the way back and in its cache.
test.each<[string, Partial<Visit>]>([
  ['a reload', { navigation: 'reload' }],
  ['the way back or forward', { navigation: 'back_forward' }],
  ['a page restored from the cache', { isRestored: true }],
  ['a typed address', { referrer: '' }],
  ['another language of the page', { referrer: `${origin}/fr/heure-sur-les-montagnes/` }],
  ['the page of the names', { referrer: `${origin}/it/noms-et-origines/` }],
  ['the credits', { referrer: `${origin}/it/credits/` }],
  ['an address that only ends like a home page', { referrer: `${origin}/old/it/` }],
  ['the home page of another site', { referrer: 'https://example.org/it/' }],
  ['a browser that does not tell the kind of visit', { navigation: undefined }],
])('%s does not come from home', (_, visit) => {
  expect(isFromHome({ ...click, ...visit })).toBe(false);
});
