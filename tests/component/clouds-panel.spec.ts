import { expect, test } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { columnsOf, getState, openParts, setState, somePlaces } from './clouds';
import { tabTo } from './keyboard';

declare global {
  /** What the page has written into the address, in order. */
  var addresses: string[];
}

const texts = it.clouds.cloudTop;

const inMetres = (height: string) => texts.height.replace('{height}', height);

const inWords = (forms: typeof texts.peaks, count: number) =>
  (count === 0 ? forms.none : count === 1 ? forms.one : forms.other).replace('{count}', String(count));

const sentence = (land: number | '<1', peaks: number, towns: number) =>
  texts.sentence
    .replace('{land}', String(land))
    .replace('{peaks}', inWords(texts.peaks, peaks))
    .replace('{towns}', inWords(texts.towns, towns));

// On the phone, for WebKit: there a press does not give a slider the focus by itself.
test('the slider sets the cloud top and tells what is above it, and a button pauses the clouds', { tag: '@phone' }, async ({ page }) => {
  const part = page.locator('.cloud-top');
  const panelHeight = async () => (await page.locator('.clouds-panel').boundingBox())!.height;

  // Without the places there is no sentence, and the panel already has its room.
  await openParts(page, ['CloudTop'], { columns: null });
  await expect(part).toContainText(inMetres('1.500'));
  await expect(part).not.toContainText(texts.sentence.split('{')[0]!);
  const heightWithoutPlaces = await panelHeight();

  await openParts(page, ['CloudTop']);
  expect(await panelHeight()).toBe(heightWithoutPlaces);
  await page.evaluate(() => {
    const replace = history.replaceState.bind(history);
    window.addresses = [];
    history.replaceState = (data, unused, url) => {
      window.addresses.push(String(url));
      replace(data, unused, url);
    };
  });
  const slider = part.getByRole('slider', { name: texts.label, exact: true });
  /** What a screen reader hears without being asked. */
  const spoken = part.locator('[aria-live]:not([aria-live="off"]), [role="status"], output');
  const spokenWords = async () => (await spoken.allTextContents()).join('').trim();
  const elsewhere = page.getByRole('button', { name: 'Aosta', exact: true });
  const addresses = () => page.evaluate(() => window.addresses);
  /** How often a screen reader finds these words when it goes through the part. */
  const found = async (words: string) => (await part.ariaSnapshot()).split(words).length - 1;

  const shows = async (height: string, numbers: string) => {
    await expect(slider).toHaveAttribute('aria-valuetext', inMetres(height));
    await expect(part).toContainText(inMetres(height));
    await expect(part).toContainText(numbers);
  };

  await expect(slider).toHaveAttribute('min', '300');
  await expect(slider).toHaveAttribute('max', '4800');
  await expect(slider).toHaveAttribute('step', '10');
  await expect(slider).toHaveValue('1500');
  await shows('1.500', sentence(66, 2, 2));
  expect(await found(sentence(66, 2, 2))).toBe(1);

  // A drag with the mouse takes the focus at once, and writes the address when it is let go.
  await elsewhere.focus();
  const box = (await slider.boundingBox())!;
  const middle = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.4, middle);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, middle, { steps: 5 });
  await expect(slider).toBeFocused();
  expect((await getState(page)).top).toBeGreaterThan(2400);
  expect(await addresses()).toEqual([]);
  await page.mouse.up();
  const { top } = await getState(page);
  await expect.poll(addresses).toEqual([`#${top}`]);
  // The edge that marks the focus is for the keyboard, not for a press.
  await expect(slider).toHaveCSS('outline-style', 'none');

  // A drag back over the last stop says nothing until it is let go.
  await expect.poll(spokenWords).not.toBe('');
  const saidAtStop = await spokenWords();
  await page.mouse.move(box.x + box.width * 0.4, middle);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, middle, { steps: 5 });
  await expect(slider).toHaveValue(String(top));
  expect(await spokenWords()).toBe('');
  await page.mouse.up();
  await expect.poll(spokenWords).toBe(saidAtStop);

  // A press on the track that is let go off the slider leaves the focus on it.
  await elsewhere.focus();
  await page.mouse.move(box.x + box.width * 0.2, middle);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y - 150);
  await page.mouse.up();
  await expect(slider).toBeFocused();

  // It gives the focus up again, to a press elsewhere and to Tab.
  await elsewhere.click();
  await expect(slider).not.toBeFocused();
  await slider.focus();
  await tabTo(page, part.getByRole('button'), true);
  await slider.focus();

  // The same while a key is held, which moves the cloud top at each repeat.
  await setState(page, { top: 1500 });
  await expect(slider).toHaveValue('1500');
  await page.evaluate(() => (window.addresses = []));
  for (let repeat = 0; repeat < 3; repeat++) await page.keyboard.down('ArrowRight');
  await shows('1.530', sentence(65, 2, 2));
  expect(await addresses()).toEqual([]);
  expect(await spokenWords()).toBe('');
  await page.keyboard.up('ArrowRight');
  await expect.poll(addresses).toEqual(['#1530']);
  await expect(spoken.filter({ hasText: sentence(65, 2, 2) })).toHaveCount(1);
  expect(await found(sentence(65, 2, 2))).toBe(1);
  expect(await panelHeight()).toBe(heightWithoutPlaces);
  await expect(slider).not.toHaveCSS('outline-style', 'none');

  // A link to another cloud top in the same tab leaves nothing of the last stop to be read.
  await page.evaluate(() => (location.hash = '#2400'));
  await expect(slider).toHaveValue('2400');
  await expect.poll(() => found(sentence(65, 2, 2))).toBe(0);
  expect(await found(sentence(48, 2, 0))).toBe(1);

  // A screen reader on a phone moves the slider without any press or key.
  await page.evaluate(() => (window.addresses = []));
  await slider.fill('2000');
  await expect.poll(addresses).toEqual(['#2000']);
  await expect(spoken.filter({ hasText: sentence(56, 2, 1) })).toHaveCount(1);

  // A stop with the same numbers as the last one is told again: the spoken copy is emptied and filled.
  await slider.fill('1600');
  await expect.poll(spokenWords).toBe(sentence(64, 2, 2));
  await page.keyboard.down('ArrowRight');
  await expect(slider).toHaveValue('1610');
  await expect.poll(spokenWords).toBe('');
  await page.keyboard.up('ArrowRight');
  await expect.poll(spokenWords).toBe(sentence(64, 2, 2));

  await setState(page, { top: 1500 });
  await expect(slider).toHaveValue('1500');
  await page.keyboard.press('PageUp');
  await shows('1.950', sentence(57, 2, 1));
  await page.keyboard.press('PageUp');
  await shows('2.400', sentence(48, 2, 0));
  for (let press = 0; press < 3; press++) await page.keyboard.press('PageUp');
  await shows('3.750', sentence(21, 1, 0));
  await page.keyboard.press('Home');
  await shows('300', sentence(90, 2, 3));
  await page.keyboard.press('End');
  await shows('4.800', sentence(0, 0, 0));

  // A click on the thumb, at its end of the slider, changes nothing but takes the focus.
  await elsewhere.focus();
  await slider.click({ position: { x: box.width - 3, y: box.height / 2 } });
  await expect(slider).toHaveValue('4800');
  await expect(slider).toBeFocused();
  await expect(slider).toHaveCSS('outline-style', 'none');

  const button = (name: string) => part.getByRole('button', { name, exact: true });
  expect((await getState(page)).isMoving).toBe(true);
  await button(texts.pause).click();
  await expect(button(texts.move)).toBeVisible();
  expect((await getState(page)).isMoving).toBe(false);
  await button(texts.move).click();
  await expect(button(texts.pause)).toBeVisible();
  expect((await getState(page)).isMoving).toBe(true);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openParts(page, ['CloudTop']);
  await expect(button(texts.move)).toBeVisible();
  expect((await getState(page)).isMoving).toBe(false);

  // A share of land that rounds to 0 is not told as 0 while a peak or a village is still above.
  const noLand = (places: typeof somePlaces) => ({ ...columnsOf(places), land: columnsOf(places).land.map(() => 0) });
  await openParts(page, ['CloudTop'], { columns: noLand(somePlaces), hash: '#3830' });
  await expect(part).toContainText(sentence('<1', 1, 0));
  await slider.press('ArrowRight');
  await expect(spoken.filter({ hasText: sentence('<1', 1, 0) })).toHaveCount(1);
  await openParts(page, ['CloudTop'], { columns: noLand(somePlaces.filter(({ kind }) => kind !== 0)) });
  await expect(part).toContainText(sentence('<1', 0, 2));
});
