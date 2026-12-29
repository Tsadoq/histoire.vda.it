import { expect, test, type Page } from '@playwright/test';
import { languages } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

const texts = { it, fr, en };
const mail = 'mail@histoire.vda.it';

const odbl = { label: 'ODbL 1.0', address: 'https://opendatacommons.org/licenses/odbl/1-0/' };
const by = { label: 'CC BY 4.0', address: 'https://creativecommons.org/licenses/by/4.0/' };
const bySa = { label: 'CC BY-SA 4.0', address: 'https://creativecommons.org/licenses/by-sa/4.0/' };
const ownLicence = 'https://polyformproject.org/licenses/noncommercial/1.0.0';
const swisstopoTerms = 'https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices';

type Use = keyof typeof en.credits.uses;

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
  change?: keyof typeof en.credits.changes;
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
    name: 'IGN, BD TOPO®, {month}',
    source: 'https://www.data.gouv.fr/datasets/bd-topo-r',
    use: 'ignFrance',
    licence: { label: 'Licence Ouverte 2.0', address: 'https://github.com/etalab/licence-ouverte/blob/master/LO.md' },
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

/** The date of BD TOPO, which its licence asks for. */
const month = { it: 'settembre 2026', fr: 'septembre 2026', en: 'September 2026' };

const main = (page: Page) => page.getByRole('main');
const to = (address: string) => `a[href=${JSON.stringify(address)}]`;
/** The entry of the list that holds the whole line `text`. */
const entry = (page: Page, text: string) =>
  main(page)
    .getByRole('listitem')
    .filter({ has: page.getByText(text, { exact: true }) });

const soft = expect.configure({ soft: true, timeout: 500 });

for (const language of languages) {
  const { credits } = texts[language];
  const named = licensed.map((source) => ({ ...source, name: source.name.replace('{month}', month[language]) }));

  test.describe(`/${language}/credits/`, () => {
    test.beforeEach(({ page }) => page.goto(`/${language}/credits/`));

    test('names each source with a link to it and to its licence, and says what it is used for', async ({ page }) => {
      for (const { name, owner, source, use, licence } of named) {
        const own = entry(page, name);
        await soft(own.getByRole('link', { name, exact: true }), name).toHaveAttribute('href', source);
        await soft(own.getByText(credits.uses[use], { exact: true }), `${name}: use`).toBeVisible();
        if (owner) await soft(own.getByText(owner, { exact: true })).toBeVisible();

        const terms = own.getByRole('link', { name: licence.label ?? credits.termsOfUse, exact: true });
        await soft(terms, `${name}: licence`).toHaveAttribute('href', licence.address);
      }
    });

    test('says what was changed in the sources whose licence asks for it', async ({ page }) => {
      for (const { name, change } of named) {
        if (!change) continue;
        await soft(entry(page, name).getByText(credits.modified), name).toBeVisible();
        await soft(entry(page, name).getByText(credits.changes[change]), name).toBeVisible();
      }
    });

    test('says that the files made from the place names are under the ODbL too', async ({ page, request }) => {
      const file = entry(page, 'Aosta Valley Place Names').getByRole('link', { name: 'names.json', exact: true });

      await expect(main(page).getByText(credits.namesFile.replace('{file}', 'names.json'))).toBeVisible();
      await expect(file).toHaveAttribute('href', '/data/names.json');
      for (const served of ['names.json', 'families.json', `explanations/${language}/00.json`]) {
        expect((await request.get(`/data/${served}`)).status(), served).toBe(200);
      }
    });

    test('names the sources without a licence, and shows none for them', async ({ page }) => {
      for (const { name, source, use } of withoutLicence) {
        const own = entry(page, credits.uses[use]);
        await soft(own.getByText(credits.uses[use], { exact: true }), use).toBeVisible();
        if (name) await soft(own.getByText(name, { exact: true })).toBeVisible();

        const links = await own.locator('a').evaluateAll((all) => all.map((link) => link.getAttribute('href')));
        soft(links, use).toEqual(source ? [source] : []);
      }
    });

    test('credits nothing else', async ({ page }) => {
      await expect(main(page).getByRole('listitem')).toHaveCount(licensed.length + withoutLicence.length);

      const links = await main(page)
        .locator('a[href^="http"]')
        .evaluateAll((all) => all.map((link) => link.getAttribute('href')!));
      const known = [
        ...licensed.flatMap(({ source, licence }) => [source, licence.address]),
        ...withoutLicence.flatMap(({ source }) => source ?? []),
        ownLicence,
      ];
      expect([...new Set(links)].sort()).toEqual([...new Set(known)].sort());
    });

    test('gives the address for corrections', async ({ page }) => {
      const line = main(page).getByText(credits.corrections.replace('{email}', mail));

      await expect(line).toBeVisible();
      await expect(line.locator(to(`mailto:${mail}`))).toHaveText(mail);
    });

    test("states the licence of the site's own work, its limits and the way to commercial use", async ({ page }) => {
      const { licence, commercial, notCovered } = credits.ownWork;

      const licenceLine = main(page).getByText(licence.replace('{licence}', 'PolyForm Noncommercial 1.0.0'));
      await expect(licenceLine).toBeVisible();
      await expect(licenceLine.locator(to(ownLicence))).toHaveText('PolyForm Noncommercial 1.0.0');

      const commercialLine = main(page).getByText(commercial.replace('{email}', mail));
      await expect(commercialLine).toBeVisible();
      await expect(commercialLine.locator(to(`mailto:${mail}`))).toHaveText(mail);

      await expect(main(page).getByText(notCovered)).toBeVisible();
    });
  });
}
