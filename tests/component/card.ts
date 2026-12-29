import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import type { Language } from '../../src/languages';
import type { Explanation } from '../../src/names/explanations';
import type { State } from '../../src/names/state';
import type { Texts } from '../../src/texts';
import { bundleStage } from './bundle';
import type * as Stage from './card.stage';
import { patience } from './map';

declare const stage: typeof Stage;

export interface MadeUp {
  id: string;
  name: string;
  kind: string;
  status: string;
  height: number | null;
  /** `single_claim` where nothing else stands. */
  agreement?: string;
  explanations: Explanation[];
}

const landslide: Explanation = {
  text: 'Il nome viene da frana.',
  details: 'La frana cadde in una notte di settembre.',
  languages: ['french'],
  theme: 'landform',
  links: ['https://example.org/frana'],
  source: 'Vocabolario dei nomi',
};
/** One of several, with a text as long as the longest of the dataset. */
const oneOf = (group: number, word: string, theme: Explanation['theme'], more: Partial<Explanation> = {}): Explanation => ({
  text: `Il nome viene dalla parola ${word}, che nelle carte del Medioevo sta accanto ai nomi dei campi, dei boschi e delle case della valle, e che secondo gli abitanti ricorda chi per primo aprì la strada verso i pascoli alti e vi costruì un riparo per l'inverno.`,
  details: `La parola ${word} si trova in due carte e in un libro.`,
  languages: ['latin'],
  theme,
  links: [`https://example.org/${word}`],
  source: `Libro della parola ${word}`,
  group,
  ...more,
});
const settlement = { kind: 'settlement', status: 'located', height: 700, explanations: [landslide] };

/**
 * Made-up places, whose facts no release of the dataset changes. Each stands for one or two cases.
 * Their ids lead to the files `01.json` to `14.json`, so a name of a file without its zero would show.
 */
export const madeUp = {
  /** Has everything, and a second explanation without a language and a link. */
  mountain: {
    id: 'vda-90049',
    name: 'Monte Frana',
    kind: 'mountain',
    status: 'located',
    height: 3583,
    explanations: [
      landslide,
      {
        text: 'Il nome ricorda un alpeggio.',
        details: 'Un libro parla di un alpeggio distrutto.',
        languages: [],
        theme: 'event_or_legend',
        links: [],
        source: 'Storia della valle',
      },
    ],
  },
  /** Partly supported, and with an approximate position. */
  pond: {
    ...settlement,
    id: 'vda-90050',
    name: 'Pian Peschiera',
    status: 'approximate',
    explanations: [
      {
        ...landslide,
        text: 'Il nome viene da peschiera.',
        details: 'Vicino alle case si trova uno stagno.',
        languages: ['franco_provencal', 'latin'],
        note: 'partly_supported',
      },
    ],
  },
  sourceNotReached: { ...settlement, id: 'vda-90051', name: 'Becco', explanations: [{ ...landslide, note: 'source_unreachable' }] },
  themeUnknown: { ...settlement, id: 'vda-90052', name: 'Vieille', explanations: [{ ...landslide, theme: 'unknown' }] },
  outsideTheTerrain: { ...settlement, id: 'vda-90053', name: 'Colle Lontano', height: 0 },
  sourceWithoutName: { ...settlement, id: 'vda-90054', name: 'Pagliaio', explanations: [{ ...landslide, source: undefined }] },
  nothingMoreToSay: { ...settlement, id: 'vda-90055', name: 'Sasso', explanations: [{ ...landslide, details: landslide.text }] },
  /** Water, whose source has three links. */
  stream: {
    ...settlement,
    id: 'vda-90056',
    name: 'Rio Lungo',
    kind: 'water',
    explanations: [
      { ...landslide, links: ['https://example.org/rio', 'https://example.com/rio', 'https://example.net/rio'] },
    ],
  },
  otherName: { ...settlement, id: 'vda-90057', name: 'Arco', explanations: [{ ...landslide, given: 'Volto Santo' }] },
  /** The text has a word that is wider than a phone. */
  longName: {
    ...settlement,
    id: 'vda-90058',
    name: 'Lambertschgasso (e Petersch-hus / Fenzer-hus / Trébélsch-hus / Eischtersch-hus)',
    explanations: [{ ...landslide, text: 'Il nome viene da Lambertschgassenhausbesitzerversammlung.' }],
  },
  /** The sources disagree. Those that say the same do not follow each other. */
  fourOpinions: {
    ...settlement,
    id: 'vda-90059',
    name: 'Quattro Pareri',
    agreement: 'conflicting',
    explanations: [
      oneOf(1, 'arla', 'plant'),
      oneOf(2, 'berna', 'water', { source: undefined, links: [] }),
      oneOf(3, 'corva', 'animal', { note: 'source_unreachable' }),
      oneOf(4, 'dorna', 'person'),
      oneOf(1, 'elva', 'landform', { note: 'partly_supported' }),
      oneOf(3, 'forna', 'building_or_settlement'),
      oneOf(3, 'garda', 'rock_or_soil'),
    ],
  },
  /** The first explanation has an old word. */
  twoOpinions: {
    ...settlement,
    id: 'vda-90060',
    name: 'Due Pareri',
    agreement: 'conflicting',
    explanations: [
      oneOf(1, 'arla', 'plant', { word: 'duae' }),
      oneOf(2, 'berna', 'water'),
      oneOf(1, 'corva', 'animal'),
      oneOf(2, 'dorna', 'person'),
    ],
  },
  /** They say different things, and all can be true. */
  opinionsThatFit: {
    ...settlement,
    id: 'vda-90061',
    name: 'Pareri Vicini',
    agreement: 'compatible',
    explanations: [oneOf(1, 'arla', 'plant'), oneOf(2, 'berna', 'water'), oneOf(1, 'corva', 'animal')],
  },
  /** The sources of the dataset disagree, but only those of one opinion are shown. */
  oneOpinionLeft: {
    ...settlement,
    id: 'vda-90062',
    name: 'Parere Rimasto',
    agreement: 'conflicting',
    explanations: [oneOf(1, 'arla', 'plant'), oneOf(1, 'berna', 'water')],
  },
} satisfies Record<string, MadeUp>;

const madeUpOf = (id: string) => Object.values<MadeUp>(madeUp).find((place) => place.id === id);

export const data = (file: string) =>
  JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));

const names: {
  id: string[];
  name: string[];
  kind: number[];
  agreement: number[];
  words: { kind: (keyof Texts['kinds'])[]; agreement: string[] };
} = data('names.json');
/** A place of the dataset, whichever comes first, and its kind. */
export const realPlace = { id: names.id[0]!, kind: names.words.kind[names.kind[0]!]! };
export const nameOf = (id: string) => madeUpOf(id)?.name ?? names.name[names.id.indexOf(id)]!;

export const fileOf = (id: string, language: Language) =>
  `explanations/${language}/${String(Number(id.slice(4)) % 64).padStart(2, '0')}.json`;

export const explanationsOf = (id: string, language: Language): Explanation[] =>
  madeUpOf(id)?.explanations ?? data(fileOf(id, language))[id];

export const explanationOf = (id: string, language: Language, number = 0) => explanationsOf(id, language)[number]!;

/** The places of the dataset whose sources disagree. */
const disputed = new Set(names.id.filter((_, row) => names.words.agreement[names.agreement[row]!] === 'conflicting'));

/** The explanations of a place by what they say: each group holds their numbers in the file, from 0. */
export const groupsOf = (id: string) => [
  ...Map.groupBy(explanationsOf(id, 'it').keys(), (number) => explanationOf(id, 'it', number).group).values(),
];

const most = (ids: string[], count: (id: string) => number) =>
  ids.reduce((one, other) => (count(other) > count(one) ? other : one));

/** Of the places whose sources disagree, the one with the most groups and the one with the most explanations. */
export function mostDisputed() {
  // There may be places of which only one group is shown.
  const ids = [...disputed].filter((id) => groupsOf(id).length > 1);
  return { groups: most(ids, (id) => groupsOf(id).length), explanations: most(ids, (id) => explanationsOf(id, 'it').length) };
}

/** Of the places whose sources do not disagree, the one with the most explanations. */
export const mostAgreed = () =>
  most(names.id.filter((id) => !disputed.has(id)), (id) => explanationsOf(id, 'it').length);

/** The explanation with the most text among those with a link, on a card of the usual width. */
export function longestExplanation(language: Language) {
  const files = new Set(names.id.map((id) => fileOf(id, language)));
  const all = [...files].flatMap((file) =>
    Object.entries<Explanation[]>(data(file)).flatMap(([id, explanations]) =>
      (disputed.has(id) ? [] : explanations).map(({ text, details, links }, explanation) => ({
        id,
        explanation,
        length: links.length && text.length + details.length,
      })),
    ),
  );
  return all.reduce((longest, each) => (each.length > longest.length ? each : longest));
}

/** For each length of a name, the id of the one with the longest word. */
export function widestNames() {
  const longestWord = (id: string) => Math.max(...nameOf(id).split(/[ -]/).map((word) => word.length));
  const byWord = [...names.id].sort((one, other) => longestWord(one) - longestWord(other));
  // Of each length the last one stays.
  return [...new Map(byWord.map((id) => [nameOf(id).length, id])).values()];
}

let bundle: ReturnType<typeof bundleStage> | undefined;

/** Adds the explanations of the made-up places to the files. A route that comes later can leave its request to this one. */
export const serveMadeUp = (page: Page) =>
  page.route('**/data/explanations/*/*.json', (route) => {
    const file = new URL(route.request().url()).pathname.replace('/data/', '');
    const language = file.split('/')[1] as Language;
    const places = Object.values(madeUp).filter(({ id }) => fileOf(id, language) === file);
    const added = Object.fromEntries(places.map(({ id, explanations }) => [id, explanations]));
    return route.fulfill({ json: { ...data(file), ...added } });
  });

/** Shows the card on the names page, over the still picture or, where a test needs its buttons, over the map. */
export async function openCard(
  page: Page,
  { language = 'it', withMap = false, ...given }: { language?: Language; withMap?: boolean } & Partial<State>,
) {
  const { code, css } = await (bundle ??= bundleStage('card.stage.ts'));
  // Never answered: the map then neither starts nor says that it failed.
  if (!withMap) await page.route('**/data/heights.bin', () => {});
  await page.goto(`/${language}/noms-et-origines/`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: code });
  const places: MadeUp[] = Object.values(madeUp);
  await page.evaluate(([language, given, places]) => stage.show(language, given, places), [language, given, places] as const);
}

export const setState = (page: Page, change: Partial<State>) => page.evaluate((change) => stage.set(change), change);
export const getState = (page: Page) => page.evaluate(() => stage.get());

/** Opens the card and says how far its lower edge moves meanwhile; what loads into it moves only the upper one. */
export const slideOf = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    stage.set({ name: undefined });
    await new Promise(requestAnimationFrame);
    stage.set({ name: id });
    const edges: number[] = [];
    for (const start = performance.now(); performance.now() - start < 500; ) {
      await new Promise(requestAnimationFrame);
      const card = document.querySelector('main .card');
      if (card) edges.push(card.getBoundingClientRect().bottom);
    }
    return Math.max(...edges) - Math.min(...edges);
  }, id);

/** Waits until the card has come to rest. */
export const expectRest = (card: Locator) =>
  card.evaluate((card) => Promise.allSettled(card.getAnimations().map(({ finished }) => finished)));

/** Fails when something lies over the target, or it cannot be scrolled into view. */
export const expectInReach = (target: Locator) => target.click({ trial: true, timeout: patience });

/** Checks that the card lies between the sides of the window, and that nothing in it has to be scrolled sideways. */
export async function expectNothingTooWide(card: Locator) {
  const tooWide = await card.evaluate((card) => {
    const { left, right } = card.getBoundingClientRect();
    if (left < 0 || right > innerWidth) return ['the card itself'];
    return [card, ...card.querySelectorAll('*')]
      .filter((element) => element.checkVisibility() && element.clientWidth > 1)
      .filter((element) => element.scrollWidth > element.clientWidth + 1 || element.getBoundingClientRect().right > right + 1)
      .map((element) => element.outerHTML.slice(0, 80));
  });
  expect(tooWide).toEqual([]);
}

export async function expectAccessible(card: Locator) {
  // While it slides in, the credit lies over its lower part.
  await expectRest(card);
  const page = card.page();
  // Over a picture axe judges no contrast, and the card lets a little of it through.
  await page.addStyleTag({ content: 'main picture, main canvas { display: none }' });
  await card.evaluate((card) => card.setAttribute('data-checked', ''));

  const { violations, incomplete } = await new AxeBuilder({ page })
    .include('[data-checked]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'cat.aria', 'cat.name-role-value'])
    .analyze();
  const notJudged = incomplete.filter(({ id }) => id === 'color-contrast');
  expect([...violations, ...notJudged].flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`))).toEqual([]);
}

/** The card of a place, which goes by its name. */
export const cardOf = (page: Page, id: string) => page.getByRole('main').getByRole('region', { name: nameOf(id) });

/** The value that stands under a label such as "Theme". */
export const factOf = (card: Locator, label: string) =>
  card
    .locator('dt')
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator('xpath=following-sibling::dd[1]');
