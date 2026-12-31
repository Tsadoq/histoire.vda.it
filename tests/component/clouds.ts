import type { Page } from '@playwright/test';
import type { Columns } from '../../src/clouds/places';
import type { State } from '../../src/clouds/state';
import type { Language } from '../../src/languages';
import { bundleStage, openStage } from './bundle';
import type * as Stage from './clouds.stage';

declare const stage: typeof Stage;

let bundle: ReturnType<typeof bundleStage> | undefined;

/** Real places with their ids, highest first. */
export const somePlaces = [
  { id: 'vda-00306', name: 'Cervino', x: 759, y: 15.7, height: 4444, kind: 0 },
  { id: 'vda-01160', name: 'Mont Emilius', x: 511.4, y: 385.5, height: 3558, kind: 0 },
  { id: 'vda-00397', name: 'Cheney', x: 743.5, y: 156.5, height: 2106, kind: 2 },
  { id: 'vda-00324', name: 'Chamois', x: 721.8, y: 188.2, height: 1833, kind: 1 },
  { id: 'vda-00048', name: 'Aosta', x: 456.1, y: 310.8, height: 582, kind: 1 },
];

/** What the page reads of `above.json`, for these places. The land goes from 90 percent at 300 m to 0 at 4,800 m. */
export const columnsOf = (places: typeof somePlaces): Columns => ({
  id: places.map(({ id }) => id),
  name: places.map(({ name }) => name),
  x: places.map(({ x }) => x),
  y: places.map(({ y }) => y),
  height: places.map(({ height }) => height),
  kind: places.map(({ kind }) => kind),
  land: Array.from({ length: 451 }, (_, step) => Math.round(90 - step / 5)),
});

interface Asked {
  language?: Language;
  /** `null` is the time before the places have loaded. */
  columns?: Columns | null;
  /** What differs from the state with which the page opens. */
  state?: Partial<State>;
  /** The part of the address from `#` on. */
  hash?: string;
}

/**
 * Shows parts of the page on the sea of clouds without the others, each where the page has it. In place of the map there
 * is a button with the name of each place, which opens its note as the names on the map do.
 */
export async function openParts(page: Page, parts: Stage.PartName[], asked: Asked = {}) {
  const { language = 'it', columns = columnsOf(somePlaces), state = {}, hash = '' } = asked;
  await openStage(page, `/${language}/mer-de-nuages/${hash}`, await (bundle ??= bundleStage('clouds.stage.ts')));
  await page.evaluate(
    ([language, parts, columns, state]) => stage.show(language, parts, columns ?? undefined, state),
    [language, parts, columns, state] as const,
  );
}

export const getState = (page: Page) => page.evaluate(() => stage.get());
export const setState = (page: Page, change: Partial<State>) => page.evaluate((change) => stage.set(change), change);
