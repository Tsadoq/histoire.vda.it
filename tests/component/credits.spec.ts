import { expect, test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };

const { credits } = it;
const mail = 'mail@histoire.vda.it';

const odbl = { label: 'ODbL 1.0', address: 'https://opendatacommons.org/licenses/odbl/1-0/' };
const by = { label: 'CC BY 4.0', address: 'https://creativecommons.org/licenses/by/4.0/' };
const bySa = { label: 'CC BY-SA 4.0', address: 'https://creativecommons.org/licenses/by-sa/4.0/' };
const ownLicence = 'https://polyformproject.org/licenses/noncommercial/1.0.0';
const swisstopoTerms = 'https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices';

type Use = keyof typeof credits.uses;

// Open each address once by hand before you add it here: no test asks the internet.
const licensed: {
  /** The whole line that the publisher asks for. */
  name: string;
  /** The line of a second owner, which has no link. */
  owner?: string;
  source: string;
  use: Use;
  /** Without a label when its text is one of the site's own. */
  licence: { label?: string; address: string };
  change?: keyof typeof credits.changes;
}[] = [
  {
    name: 'Aosta Valley Place Names',
    source: 'https://github.com/Tsadoq/aosta-valley-toponyms',
    use: 'placeNames',
    licence: odbl,
  },
  {
    name: '© OpenStreetMap contributors',
    source: 'https://www.openstreetmap.org/copyright',
    use: 'openStreetMap',
    licence: odbl,
  },
  {
    name: 'Istituto Geografico Militare, Database di Sintesi Nazionale',
    source: 'https://igmi.esercito.difesa.it/servizi/database-di-sintesi-nazionale',
    use: 'igmSintesi',
    licence: odbl,
  },
  {
    name: 'Istituto Geografico Militare, Database della Toponomastica Italiana',
    source: 'https://igmi.esercito.difesa.it/servizi/dbti',
    use: 'igmToponyms',
    licence: by,
    change: 'placeData',
  },
  {
    name: 'Dati estratti dal Modello Digitale del Terreno (DTM) della Regione Autonoma Valle d’Aosta',
    source: 'https://geoportale.regione.vda.it/download/dtm/',
    use: 'terrain',
    licence: by,
    change: 'terrain',
  },
  {
    name: 'Dati estratti dal Repertorio cartografico SCT della Regione Autonoma Valle d’Aosta',
    owner: 'Dati estratti dal Repertorio cartografico SCT dell’Institut Agricole Régional - IAR',
    source: 'https://geoportale.regione.vda.it/informazioni/open-data/',
    use: 'regionOpenData',
    licence: by,
    change: 'placeData',
  },
  { name: 'GeoNames', source: 'https://www.geonames.org/', use: 'geoNames', licence: by, change: 'placeData' },
  {
    name: 'Wikipedia, List of mountains of the Alps over 4000 metres',
    source: 'https://en.wikipedia.org/wiki/List_of_Alpine_four-thousanders',
    use: 'fourThousanders',
    licence: bySa,
    change: 'summits',
  },
  { name: '©swisstopo', source: swisstopoTerms, use: 'swisstopo', licence: { address: swisstopoTerms } },
  {
    // Its licence asks for the date of the data.
    name: 'IGN, BD TOPO®, settembre 2026',
    source: 'https://www.data.gouv.fr/datasets/bd-topo-r',
    use: 'ignFrance',
    licence: { label: 'Licence Ouverte 2.0', address: 'https://github.com/etalab/licence-ouverte/blob/master/LO.md' },
  },
  {
    name: 'HYG Database v4.4 by David Nash (astronexus)',
    source: 'https://codeberg.org/astronexus/hyg',
    use: 'stars',
    licence: bySa,
    change: 'stars',
  },
  {
    name: 'Geologica',
    source: 'https://github.com/googlefonts/geologica',
    use: 'font',
    licence: { label: 'SIL Open Font License 1.1', address: 'https://openfontlicense.org/' },
  },
];

const withoutLicence: { name?: string; source?: string; use: Use }[] = [
  { name: 'Joseph-Marie Henry, Histoire populaire, religieuse et civile de la Vallée d’Aoste, 1929', use: 'henry' },
  { use: 'citedWorks' },
  { use: 'webPages' },
  {
    name: 'Nouvelles du Centre d’études francoprovençales René Willien, 45 (2002)',
    source: 'https://www.centre-etudes-francoprovencales.eu/bollettini/nouvelles-centre-45-2002-682.pdf',
    use: 'legends',
  },
  {
    name: 'Italia.it',
    source: 'https://www.italia.it/it/valle-aosta/ponte-romano-pont-saint-martin',
    use: 'devilsBridge',
  },
];

const main = (page: Page) => page.getByRole('main');
const to = (address: string) => `a[href=${JSON.stringify(address)}]`;
/** The entry of the list that holds the whole line `text`. */
const entry = (page: Page, text: string) =>
  main(page)
    .getByRole('listitem')
    .filter({ has: page.getByText(text, { exact: true }) });

const soft = expect.configure({ soft: true, timeout: 500 });

test.beforeEach(({ page }) => page.goto('/it/credits/'));

test("names each source with its link and licence, or none, and states the licence of the site's own work", async ({ page }) => {
  // The site's own work: its licence, the limits of that, and the address for commercial use and corrections.
  const { licence, commercial, notCovered } = credits.ownWork;

  const licenceLine = main(page).getByText(licence.replace('{licence}', 'PolyForm Noncommercial 1.0.0'));
  await soft(licenceLine).toBeVisible();
  await soft(licenceLine.locator(to(ownLicence))).toHaveText('PolyForm Noncommercial 1.0.0');
  await soft(main(page).getByText(notCovered)).toBeVisible();

  // The code of others in the built site: its licences ask that their text goes with it, and the build writes them down.
  const { otherCode, otherLicences } = credits.ownWork;
  const otherLine = main(page).getByText(otherCode.replace('{licences}', otherLicences));
  await soft(otherLine).toBeVisible();
  await soft(otherLine.locator(to('/licences.txt'))).toHaveText(otherLicences);
  const licences = await page.request.get('/licences.txt');
  // As plain text, which a browser shows in place.
  soft(licences.headers()['content-type']).toMatch(/^text\/plain.*utf-8/i);
  const notices = (await licences.text()).split(/^## /m);
  const packages = ['preact', '@preact/signals', '@preact/signals-core', '@astrojs/preact', '@astrojs/preact-renderer', 'delaunator'];
  // Every package that the build lists has its text, so that a new one without a notice fails too.
  for (const notice of notices.slice(1)) {
    const [heading, ...text] = notice.split('\n');
    soft(text.join('').trim().length, heading).toBeGreaterThan(200);
  }
  for (const name of packages) {
    soft(notices.find((notice) => notice.startsWith(`${name} - `)) ?? '', name).toMatch(/Copyright[^]*Permission/);
  }

  for (const text of [commercial, credits.corrections]) {
    const line = main(page).getByText(text.replace('{email}', mail));
    await soft(line).toBeVisible();
    await soft(line.locator(to(`mailto:${mail}`))).toHaveText(mail);
  }

  for (const { name, owner, source, use, licence, change } of licensed) {
    const own = entry(page, name);
    await soft(own.getByRole('link', { name, exact: true }), name).toHaveAttribute('href', source);
    await soft(own.getByText(credits.uses[use], { exact: true }), `${name}: use`).toBeVisible();
    if (owner) await soft(own.getByText(owner, { exact: true })).toBeVisible();

    const terms = own.getByRole('link', { name: licence.label ?? credits.termsOfUse, exact: true });
    await soft(terms, `${name}: licence`).toHaveAttribute('href', licence.address);
    if (!change) continue;
    await soft(own.getByText(credits.modified), `${name}: change`).toBeVisible();
    await soft(own.getByText(credits.changes[change]), `${name}: change`).toBeVisible();
  }
  // The files made from the place names fall under the same licence.
  const file = entry(page, 'Aosta Valley Place Names').getByRole('link', { name: 'names.json', exact: true });
  await soft(main(page).getByText(credits.namesFile.replace('{file}', 'names.json'))).toBeVisible();
  await soft(file).toHaveAttribute('href', '/data/names.json');
  const placeNames = entry(page, 'Aosta Valley Place Names');
  const above = page.getByRole('link', { name: 'above.json', exact: true });
  await soft(placeNames.locator(above)).toHaveAttribute('href', '/data/above.json');
  await soft(placeNames.locator('p').filter({ has: above })).toContainText('ODbL');
  // The heights of the terrain are also raised at the places.
  const terrain = entry(page, licensed.find(({ use }) => use === 'terrain')!.name);
  await soft(terrain).toContainText(/(alzat|sollevat)\p{L}*[^.;]*(luogh|località)|(luogh|località)[^.;]*(alzat|sollevat)/iu);

  for (const { name, source, use } of withoutLicence) {
    const own = entry(page, credits.uses[use]);
    await soft(own.getByText(credits.uses[use], { exact: true }), use).toBeVisible();
    if (name) await soft(own.getByText(name, { exact: true })).toBeVisible();

    const links = await own.locator('a').evaluateAll((all) => all.map((link) => link.getAttribute('href')));
    soft(links, use).toEqual(source ? [source] : []);
  }
});
