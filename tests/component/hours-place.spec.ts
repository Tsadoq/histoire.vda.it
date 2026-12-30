import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Request, type Route } from '@playwright/test';
import { bestMoment } from '../../src/hours/sun';
import { placeIds, type Place, type PlaceId } from '../../src/hours/types';
import it from '../../src/texts/it.json' with { type: 'json' };
import { getState, openParts, picture, setState } from './hours';

const { places } = it.hours;
/** The year of the browser's clock. */
const year = 2026;

/** The peak that each place opens on: Becca di Nona, Barbeston twice, Grivola and Mont de Nona. */
const peaks: Record<PlaceId, string> = {
  aosta: 'vda-00156',
  chatillon: 'vda-00124',
  'saint-vincent': 'vda-00124',
  'saint-pierre': 'vda-00174',
  pallusieux: 'vda-01152',
};

function peakOf(id: PlaceId) {
  const file = new URL(`../../public/data/hours/${id}.json`, import.meta.url);
  const place: Place = JSON.parse(readFileSync(file, 'utf8'));
  const number = place.hourPeaks.findIndex((peak) => peak.id === peaks[id]);
  return { place, number, peak: place.hourPeaks[number]! };
}

/** What the page shows first at a place: the best moment of the year for that peak, and no note on a phone. */
function opened(id: PlaceId) {
  const { place, peak } = peakOf(id);
  return { place: id, moment: bestMoment(peak, place, year), live: false, playing: false };
}

/** The same on a desktop, where the note of that peak is open, without a bar. */
const withNote = (id: PlaceId) => ({ ...opened(id), note: { peak: peakOf(id).number, pauses: false } });

/** Waits until the page has this state; before the first place arrives it has none. */
const shows = (page: Page, state: object) =>
  expect(async () => expect(await getState(page)).toEqual(state)).toPass({ timeout: 5000 });

const failOnce = (page: Page, address: string) => page.route(address, (route) => route.abort(), { times: 1 });

/** A wait that would else last until the test runs out of time, without saying where, ends with the name of its step. */
const within = <T>(step: string, wait: Promise<T>) => test.step(step, () => wait, { timeout: 10_000 });

/** Keeps the next answer for an address back, for the test to give it later with `release`. */
async function hold(page: Page, address: string, name: string) {
  let arrived: (route: Route) => void;
  const asked = new Promise<Route>((resolve) => (arrived = resolve));
  let isNext = true;
  // Without `times`: when the last route of a page expires, Playwright lets go of all that the page still holds.
  await page.route(address, (route) => {
    if (!isNext) return route.fallback();
    isNext = false;
    arrived(route);
  });
  return { name, held: () => within(`the page asks for ${name}`, asked) };
}

/** Lets a held answer come, or fail, and gives the page the time to act on it. */
async function release(page: Page, { name, held }: Awaited<ReturnType<typeof hold>>, fails = false) {
  const route = await held();
  // The page gives a request up after 20 s; the wait for its end, which has passed, would not end.
  expect(route.request().failure(), `the page gave up ${name} before the test answered`).toBeNull();
  const isThis = (request: Request) => request === route.request();
  const done = fails ? page.waitForEvent('requestfailed', isThis) : page.waitForEvent('requestfinished', isThis);
  await (fails ? route.abort() : route.fallback());
  await within(`the answer for ${name} ends`, done);
  // The page decodes a picture after it has arrived, and shows the place only then. Nothing tells when it has not.
  await page.waitForTimeout(500);
}

test('a place opens and can fail', { tag: '@phone' }, async ({ page }) => {
  // Its many steps add up on a busy machine, and a wait that does not end has to say so before the test ends.
  test.slow();
  await page.clock.setFixedTime(`${year}-03-15T12:00:00Z`);
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  const choice = page.getByRole('combobox', { name: places.label });
  const failed = page.getByText(places.failed);
  const tryAgain = page.getByRole('button', { name: places.tryAgain });
  // What holds the choice and the message takes the focus of the button that goes away. On a phone, the focus on the
  // choice would open its list.
  const box = page.getByRole('group', { name: places.label });

  /** Chooses a place, which then opens and is in the address. */
  async function choose(id: PlaceId, state: object = opened(id)) {
    await choice.selectOption(id);
    await shows(page, state);
    await expect(page).toHaveURL(new RegExp(`#lieu=${id}$`));
    await expect(choice).toHaveValue(id);
    await expect(failed).toBeHidden();
  }

  const goToHash = (hash: string) => page.evaluate((hash) => (location.hash = hash), hash);

  // Without the picture of the first place.
  await failOnce(page, picture('aosta'));
  await openParts(page, ['Places']);
  await expect(failed).toBeVisible();
  await expect(choice.locator('option')).toHaveText(placeIds.map((id) => places.names[id]));
  // With the keyboard, since in WebKit a click gives the focus to the box by itself.
  await tryAgain.press('Enter');
  await shows(page, opened('aosta'));
  await expect(failed).toBeHidden();
  await expect(box).toBeFocused();
  const steps = await page.evaluate(() => history.length);

  await choose('saint-pierre');

  // Without the data of another place, the choice shows the place tried, while the page and the address stay.
  const withoutData = () =>
    page.route('**/data/hours/pallusieux.json', (route) => route.fulfill({ status: 500 }), { times: 1 });
  await withoutData();
  await choice.selectOption('pallusieux');
  await expect(failed).toBeVisible();
  await expect(choice).toHaveValue('pallusieux');
  await expect(page).toHaveURL(/#lieu=saint-pierre$/);
  expect(await getState(page)).toEqual(opened('saint-pierre'));

  // Choosing the place on screen again ends the attempt, and keeps the day and time that the visitor has set.
  const kept = { ...opened('saint-pierre'), moment: opened('saint-pierre').moment + 90_000_000 };
  await setState(page, { moment: kept.moment });
  await choice.selectOption('saint-pierre');
  await expect(failed).toBeHidden();
  await expect(choice).toHaveValue('saint-pierre');
  await expect(page).toHaveURL(/#lieu=saint-pierre$/);
  // A place that opened anew would do so a frame or two later.
  await page.waitForTimeout(500);
  expect(await getState(page)).toEqual(kept);

  await withoutData();
  await choice.selectOption('pallusieux');
  await expect(failed).toBeVisible();
  await tryAgain.press('Enter');
  await shows(page, opened('pallusieux'));
  await expect(page).toHaveURL(/#lieu=pallusieux$/);
  await expect(failed).toBeHidden();
  await expect(box).toBeFocused();

  // The last choice wins over two earlier ones that end after it, one well and one badly.
  const late = await hold(page, picture('chatillon'), 'Châtillon, chosen first');
  const lost = await hold(page, picture('saint-vincent'), 'Saint-Vincent, which fails late');
  await choice.selectOption('chatillon');
  await choice.selectOption('saint-vincent');
  await choose('aosta');
  await release(page, late);
  await release(page, lost, true);
  expect(await getState(page)).toEqual(opened('aosta'));
  await expect(page).toHaveURL(/#lieu=aosta$/);
  await expect(choice).toHaveValue('aosta');
  await expect(failed).toBeHidden();

  // The place on screen, chosen again while another one still loads: the other one does not come any more.
  const stayed = { ...opened('aosta'), moment: opened('aosta').moment + 90_000_000 };
  await setState(page, { moment: stayed.moment });
  const slow = await hold(page, picture('saint-vincent'), 'Saint-Vincent, given up for the place on screen');
  await choice.selectOption('saint-vincent');
  await expect(choice).toHaveValue('saint-vincent');
  await expect(page).toHaveURL(/#lieu=aosta$/);
  await choice.selectOption('aosta');
  await release(page, slow);
  expect(await getState(page)).toEqual(stayed);
  await expect(choice).toHaveValue('aosta');
  await expect(page).toHaveURL(/#lieu=aosta$/);

  // The rest of the five places; one that has loaded is not loaded again.
  await choose('chatillon');
  await choose('saint-vincent');
  await choose('saint-pierre');
  expect(asked.filter((path) => path === '/data/hours/saint-pierre.json')).toHaveLength(1);
  expect(await page.evaluate(() => history.length), 'no step is added to the history').toBe(steps);

  // An unknown place in the address opens Aosta; on a desktop with the note of the peak open.
  await page.setViewportSize({ width: 1440, height: 900 });
  await failOnce(page, picture('aosta'));
  await openParts(page, ['Places'], { hash: '#lieu=nowhere' });
  await expect(failed).toBeVisible();
  await expect(choice).toHaveValue('aosta');
  await tryAgain.click();
  await shows(page, withNote('aosta'));
  await choose('chatillon', withNote('chatillon'));

  // A new address on the open page changes the place.
  await goToHash('lieu=saint-pierre');
  await shows(page, withNote('saint-pierre'));
  await expect(choice).toHaveValue('saint-pierre');

  // A new address that names the place on screen keeps the day and time.
  const still = { ...opened('saint-pierre'), moment: opened('saint-pierre').moment + 90_000_000 };
  await setState(page, { moment: still.moment });
  await goToHash('lieu=saint-pierre&from=a-link');
  // A place that opened anew would do so a frame or two later.
  await page.waitForTimeout(500);
  expect(await getState(page)).toEqual(still);

  // A new address whose place does not arrive, then the place on screen again: the address names it again.
  await withoutData();
  await goToHash('lieu=pallusieux');
  await expect(failed).toBeVisible();
  await expect(choice).toHaveValue('pallusieux');
  await choice.selectOption('saint-pierre');
  await expect(failed).toBeHidden();
  await expect(page).toHaveURL(/#lieu=saint-pierre$/);
  expect(await getState(page)).toEqual(still);

  // A shared link whose place does not arrive: the choice names that place. While the page still has none, the
  // visitor then chooses one and another: the last one opens it.
  await page.setViewportSize({ width: 390, height: 844 });
  await failOnce(page, picture('pallusieux'));
  await openParts(page, ['Places'], { hash: '#lieu=pallusieux' });
  await expect(failed).toBeVisible();
  await expect(choice).toHaveValue('pallusieux');
  const first = await hold(page, picture('chatillon'), 'Châtillon, chosen before the page has a place');
  const last = await hold(page, picture('saint-vincent'), 'Saint-Vincent, chosen after it');
  await choice.selectOption('chatillon');
  await choice.selectOption('saint-vincent');
  await release(page, first);
  await expect(getState(page), 'the earlier choice does not open the page').rejects.toThrow();
  await release(page, last);
  await shows(page, opened('saint-vincent'));
  await expect(page).toHaveURL(/#lieu=saint-vincent$/);

  // The first place still loads when the visitor chooses another one: the first one never opens.
  const unwanted = await hold(page, picture('aosta'), 'the first place, Aosta');
  await openParts(page, ['Places']);
  // Only once the page has asked for it: a choice made before would be the first place that the page loads.
  await unwanted.held();
  const chosen = await hold(page, picture('chatillon'), 'Châtillon, chosen while Aosta loads');
  await choice.selectOption('chatillon');
  await release(page, unwanted);
  await expect(getState(page), 'the place that was loading does not open the page').rejects.toThrow();
  await release(page, chosen);
  await shows(page, opened('chatillon'));
});
