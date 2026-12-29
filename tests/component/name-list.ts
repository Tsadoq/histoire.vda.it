import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { Language } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

export const texts = { it, fr, en };

interface Names {
  id: string[];
  name: string[];
  kind: number[];
  themes: number[][];
  languages: number[][];
  communes: number[][];
  otherNames: string[][];
  x: (number | null)[];
  y: (number | null)[];
  height: (number | null)[];
  exactKind: number[];
  status: number[];
  words: Record<'themes' | 'languages' | 'communes' | 'exactKind' | 'status', string[]> & { kind: (keyof typeof it.kinds)[] };
}

export const names: Names = JSON.parse(
  readFileSync(new URL('../../public/data/names.json', import.meta.url), 'utf8'),
);
export const all = names.id.map((_, place) => place);

const animal = names.words.themes.indexOf('animal');
export const animals = all.filter((place) => names.themes[place]!.includes(animal));

/** Only letters and digits, without accents or capitals, so that signs between the words do not matter. */
export const plain = (text: string) =>
  text
    .replace(/œ/gi, 'oe')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** What the row of a place says: its name, its communes and its kind. */
export function rowText(place: number, language: Language = 'it', { name, communes, kind, words } = names) {
  const inCommunes = communes[place]!.map((commune) => words.communes[commune]!);
  return plain([name[place]!, ...inCommunes, texts[language].kinds[words.kind[kind[place]!]!].name].join(' '));
}

/** Made-up places, whose order and rows no release of the dataset changes. The first eight are about animals, one of them about a plant. */
export const madeUp = (() => {
  const communes = ['Sasso', 'Monte', 'Valbella', 'Lagonero', 'Pietrafitta', 'Roccia'];
  const places: [string, string[], keyof typeof it.kinds][] = [
    ['Zouc', ['Monte'], 'mountain'],
    ['arpette', [], 'mountain'],
    ['Ecot', ['Valbella'], 'settlement'],
    ['Arpe', ['Valbella'], 'water'],
    ['yon', ['Monte', 'Sasso'], 'route'],
    ['Écluse', communes, 'building'],
    ['Arpe', ['Monte'], 'farmland_and_woods'],
    ['école', ['Sasso'], 'terrain'],
  ];
  for (let number = 1000; number < 2200; number++) places.push([`Prato ${number}`, ['Sasso'], 'settlement']);
  const kind = Object.keys(it.kinds) as (keyof typeof it.kinds)[];
  return {
    id: places.map((_, place) => `made-up-${place}`),
    name: places.map(([name]) => name),
    kind: places.map(([, , word]) => kind.indexOf(word)),
    themes: places.map((_, place) => (place === 1 ? [0, 1] : place < 8 ? [0] : [])),
    languages: places.map((): number[] => []),
    communes: places.map(([, words]) => words.map((word) => communes.indexOf(word))),
    otherNames: places.map((): string[] => []),
    x: places.map(() => null),
    y: places.map(() => null),
    height: places.map(() => null),
    exactKind: places.map(() => 0),
    status: places.map(() => 0),
    words: {
      kind,
      themes: ['animal', 'plant', 'water'],
      languages: ['latin'],
      communes,
      exactKind: ['hamlet'],
      status: ['not_found'],
    },
  };
})();

export const panelOf = (page: Page, language: Language = 'it') =>
  page.getByRole('main').getByRole('dialog', { name: texts[language].names.list.title, exact: true });
export const openerOf = (page: Page, language: Language = 'it') =>
  page.getByRole('main').getByRole('button', { name: texts[language].names.list.open, exact: true });
export const lettersOf = (page: Page) =>
  panelOf(page).getByRole('group', { name: it.names.list.letters, exact: true }).getByRole('button', { disabled: false });

/** The rows that are built. */
export const rowsOf = (page: Page, language: Language = 'it') => panelOf(page, language).locator('[aria-posinset]');
/** The button of the row at a position from 1 on. */
export const rowAt = (page: Page, position: number) =>
  panelOf(page).locator(`[aria-posinset="${position}"]`).getByRole('button');

/** Opens the names page over the still picture of the map. */
export async function openPage(page: Page, { language = 'it', from }: { language?: Language; from?: Names } = {}) {
  if (from) await page.route('**/data/names.json', (route) => route.fulfill({ json: from }));
  // Never answered: the map then neither starts nor says that it failed.
  await page.route('**/data/heights.bin', () => {});
  await page.goto(`/${language}/noms-et-origines/`);
  await expect(openerOf(page, language)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

export async function showList(page: Page, options?: Parameters<typeof openPage>[1]) {
  await openPage(page, options);
  await openerOf(page, options?.language).click();
  await expect(panelOf(page, options?.language)).toBeVisible();
}

/** Changes the part of the address from `#` on, as a link does. */
export const goTo = (page: Page, hash: string) => page.evaluate((hash) => void (location.hash = hash), hash);

/** The id of the open name. */
export const openName = (page: Page) => new URLSearchParams(new URL(page.url()).hash.slice(1)).get('nom');

export const withoutWebGL2 = (page: Page) =>
  page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });

/**
 * Goes through the list as the cursor of a screen reader does: from a row to its neighbour in the page, which the
 * browser scrolls into view, without focus and without a key that the page could hear.
 */
export const readThrough = (page: Page, towards: 'end' | 'start') =>
  rowsOf(page).first().evaluate(async (first, towards) => {
    const list = first.closest('[role=list]');
    if (!list) throw new Error('Safari takes a list without bullets for one only when it has role="list".');

    const step = towards === 'end' ? 1 : -1;
    const built = () => [...list.querySelectorAll<HTMLElement>('[aria-posinset]')];
    const positionOf = (row?: HTMLElement) => Number(row?.ariaPosInSet);
    const neighbourOf = (row: HTMLElement) => {
      const rows = built();
      const next = rows[rows.indexOf(row) + step];
      return positionOf(next) === positionOf(row) + step ? next : undefined;
    };

    const partsOf = (row: HTMLElement) => [...row.querySelector('button')!.children].map((part) => part.textContent).join('\n');

    const heard: { position: number; size: number; text: string }[] = [];
    let mostBuilt = 0;
    let row = built().at(towards === 'end' ? 0 : -1);
    while (row) {
      const position = positionOf(row);
      heard.push({ position, size: Number(row.ariaSetSize), text: partsOf(row) });
      mostBuilt = Math.max(mostBuilt, list.querySelectorAll('[aria-posinset]').length);
      row.scrollIntoView({ block: 'nearest' });

      let next = neighbourOf(row);
      const isLast = position === (towards === 'end' ? Number(row.ariaSetSize) : 1);
      for (const start = performance.now(); !next && !isLast && performance.now() - start < 3000; ) {
        await new Promise(requestAnimationFrame);
        if (!row.isConnected || positionOf(row) !== position) {
          throw new Error(`Row ${position} is lost under the cursor.`);
        }
        next = neighbourOf(row);
      }
      row = next;
    }
    return { heard, mostBuilt };
  }, towards);
