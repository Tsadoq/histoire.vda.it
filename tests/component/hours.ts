import type { Page } from '@playwright/test';
import type { Language } from '../../src/languages';
import type { PlaceId } from '../../src/hours/types';
import { bundleStage } from './bundle';
import type * as Stage from './hours.stage';

declare const stage: typeof Stage;

let bundle: ReturnType<typeof bundleStage> | undefined;

interface Asked {
  language?: Language;
  /** Aosta without another place. Without a state the parts are as before a place is there, which only `Places` shows. */
  state?: Partial<Stage.Given> & { moment: number };
  /** The part of the address from `#` on. */
  hash?: string;
}

/**
 * Shows parts of the hours page without the others, each where the page has it, with the real data and pictures.
 * A test answers a request itself with `page.route`, before or after this call: for a picture with
 * `picture(place)`, for another file imported with `?url&no-inline` with its name, as in `**\/stage/stars.json`.
 */
export async function openParts(page: Page, parts: Stage.PartName[], { language = 'it', state, hash = '' }: Asked = {}) {
  const { code, css, files } = await (bundle ??= bundleStage('hours.stage.ts'));
  // On the context, whose routes come after those of the page.
  await page.context().route('**/heure-sur-les-montagnes/', async (route) => {
    const response = await route.fetch();
    // The program of the page would load the same files.
    const body = (await response.text()).replace(/<astro-island[^]*<\/astro-island>/, '');
    await route.fulfill({ response, body });
  });
  await page.context().route('**/stage/*', (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = files.get(path);
    if (!body) return route.abort();
    return route.fulfill({ body, contentType: path.endsWith('.json') ? 'application/json' : 'image/webp' });
  });
  // Another part after `#` alone would not load the page again.
  await page.goto('about:blank');
  await page.goto(`/${language}/heure-sur-les-montagnes/${hash}`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: code });
  const given = state && { place: 'aosta' as const, live: false, playing: false, ...state };
  await page.evaluate(([language, parts, given]) => stage.show(language, parts, given), [language, parts, given] as const);
}

/** The address of the picture of a place on the stage. */
export const picture = (place: PlaceId) => `**/stage/${place}.webp`;

export const setState = (page: Page, change: Partial<Stage.Given>) => page.evaluate((change) => stage.set(change), change);
export const getState = (page: Page) => page.evaluate(() => stage.get());
export const goToPeak = (page: Page, peak: number) => page.evaluate((peak) => stage.goToPeak(peak), peak);
/** What the view last said of its drawing; without `View` on the stage, what stands in for it. */
export const getFrame = (page: Page) => page.evaluate(() => stage.frame());
/** Draws the stars of the present state on `canvas.stars`, an empty canvas over the scene. */
export const showStars = (page: Page, strength?: number) => page.evaluate((strength) => stage.stars(strength), strength);
