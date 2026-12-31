import { readFileSync } from 'node:fs';
import { test, type Locator, type Page } from '@playwright/test';
import type { Columns } from '../../src/clouds/places';
import { counted, written } from '../../src/number';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { tabKey } from './keyboard';
import { canvasOf, expect, expectMap, patience, photograph, pixelsOf, withoutTransitions } from './map';
import { followFrames, settle, spotsOf } from './map-alone';

test.describe.configure({ timeout: 8 * patience });
// The clouds are then still until the button moves them, and each change is there at once.
test.use({ actionTimeout: patience, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } });

const texts = { it, fr };
const columns = JSON.parse(readFileSync(new URL('../../public/data/above.json', import.meta.url), 'utf8')) as Columns;
const cervino = columns.name.indexOf('Cervino');

const phone = { width: 390, height: 844 };
/** Phones whose browser shows its bars. */
const betweenBars = [
  { width: 390, height: 664 },
  { width: 393, height: 659 },
  { width: 430, height: 740 },
  { width: 375, height: 667 },
];
const desktop = { width: 1440, height: 900 };
const lowPhone = { width: 320, height: 568 };
const phoneOnItsSide = { width: 667, height: 375 };
const lowWindow = { width: 1024, height: 480 };
/** A small window at 400 %. */
const enlarged = { width: 320, height: 256 };

/** The sentence at a cloud top, with the numbers counted here. */
function sentenceAt(top: number, language: 'it' | 'fr' = 'it') {
  const { sentence, peaks, towns } = texts[language].clouds.cloudTop;
  const kinds = columns.kind.filter((_, row) => columns.height[row]! > top);
  const some = (forms: typeof peaks, count: number) => (count ? counted(language, forms, count) : forms.none);
  const ofPeaks = kinds.filter((kind) => kind === 0).length;
  return sentence
    .replace('{land}', written(language, columns.land[(top - 300) / 10]!))
    .replace('{peaks}', some(peaks, ofPeaks))
    .replace('{towns}', some(towns, kinds.length - ofPeaks));
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const sliderOf = (page: Page, language: 'it' | 'fr' = 'it') =>
  page.getByRole('slider', { name: texts[language].clouds.cloudTop.label, exact: true });
const noteOf = (page: Page) => page.getByRole('region', { name: 'Cervino', exact: true });
const explanationOf = (page: Page) => page.getByText(it.clouds.explanation.text, { exact: true });

/** The slider, the height in large figures and the sentence all show this cloud top. */
async function expectTop(page: Page, top: number, language: 'it' | 'fr' = 'it') {
  await expect(sliderOf(page, language)).toHaveValue(`${top}`);
  const height = texts[language].clouds.cloudTop.height.replace('{height}', written(language, top));
  await expect(page.locator('.cloud-top b')).toHaveText(height);
  await expect(page.locator('.cloud-top-sentence')).toHaveText(sentenceAt(top, language));
}

async function setTop(page: Page, top: number) {
  await sliderOf(page).fill(`${top}`);
  await settle(page);
}

async function resize(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await expect.poll(() => canvasOf(page).evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth)).toBeCloseTo(1, 2);
  await settle(page);
}

const setLetters = (page: Page, size: string) =>
  page.evaluate((size) => void (document.documentElement.style.fontSize = size), size);

const boxOf = async (element: Locator) => (await element.boundingBox())!;

/** The names that can be seen on the map, each with its box in the window. */
const namesOn = (page: Page) =>
  page.locator('.map-labels > *').evaluateAll((names) =>
    names
      .filter((name) => name.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((name) => {
        const { left, top, right, bottom } = name.getBoundingClientRect();
        return { name: name.textContent!, left, top, right, bottom };
      }),
  );

/** Which names of the map lie under something, and what that is. */
async function coveredNames(page: Page) {
  const covers = await page.locator('.glass, .map-credit, .map-buttons').evaluateAll((covers) =>
    covers.map((cover) => {
      const { left, top, right, bottom } = cover.getBoundingClientRect();
      return { cover: cover.className, left, top, right, bottom };
    }),
  );
  return (await namesOn(page)).flatMap(({ name, ...a }) =>
    covers
      .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
      .map(({ cover }) => `${name} under ${cover}`),
  );
}

/** The highest place that carries a name; two places can share one. */
const heightOf = (name: string) => Math.max(...columns.height.filter((_, row) => columns.name[row] === name));

/**
 * What is wrong with how the parts over the map lie: one that is always there and is hidden, two that overlap, and a
 * control or a text of which the visitor cannot bring each edge into sight, also by scrolling.
 */
const faultsOf = (page: Page) =>
  page.evaluate(() => {
    const faults: string[] = [];
    const isShown = (element: Element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const nameOf = (element: Element) =>
      element.getAttribute('aria-label') ?? `${element.className || element.tagName} "${element.textContent!.trim().slice(0, 25)}"`;

    /** What can be seen of an element that lies in something that scrolls. */
    const seenOf = (element: Element) => {
      let { left, top, right, bottom } = element.getBoundingClientRect();
      for (let around = element.parentElement; around; around = around.parentElement) {
        if (getComputedStyle(around).overflowY === 'visible') continue;
        const box = around.getBoundingClientRect();
        [left, top] = [Math.max(left, box.left), Math.max(top, box.top)];
        [right, bottom] = [Math.min(right, box.right), Math.min(bottom, box.bottom)];
      }
      return { left, top, right, bottom };
    };
    const ofMap = [...document.querySelectorAll('main button')].filter(
      (button) => !button.closest('.clouds-side, .map-labels'),
    );
    const always = [
      ...['.home', '.clouds-panel h1', '.cloud-top b', '.cloud-top button', '.cloud-top input', '.cloud-top-sentence'],
      ...['.explanation > button', '.map-credit'],
    ];
    for (const part of always) if (![...document.querySelectorAll(part)].some(isShown)) faults.push(`${part} is hidden`);
    const buttons = ofMap.filter(isShown).length;
    if (document.querySelector('canvas.map.drawn') && buttons < 3) faults.push(`${buttons} of the 3 buttons of the map show`);

    const parts = [
      ...document.querySelectorAll('.home, .clouds-panel, .place-note, main [role="alert"], .map-credit'),
      ...ofMap,
    ].filter(isShown);
    parts.forEach((one, at) => {
      for (const other of parts.slice(at + 1)) {
        const [a, b] = [seenOf(one), seenOf(other)];
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (across > 0.5 && down > 0.5) faults.push(`${nameOf(one)} and ${nameOf(other)} overlap`);
      }
    });

    /** Whether the points can be seen after a scroll that the visitor can do too. */
    const reaches = (element: Element, block: ScrollLogicalPosition, points: (box: DOMRect) => [number, number][]) => {
      element.scrollIntoView({ block, inline: 'nearest', behavior: 'instant' });
      for (let around = element.parentElement; around; around = around.parentElement) {
        const isRoot = around === document.documentElement;
        if (around.scrollTop && !isRoot && !/auto|scroll/.test(getComputedStyle(around).overflowY)) return false;
      }
      return points(element.getBoundingClientRect()).every(([x, y]) => element.contains(document.elementFromPoint(x, y)));
    };
    const scrolled = [...document.querySelectorAll('main *')]
      .filter(({ scrollTop }) => scrollTop)
      .map((element) => [element, element.scrollTop] as const);

    const controls = [...document.querySelectorAll('.home, main a, main button, main input')].filter(
      (control) => isShown(control) && !control.closest('.map-labels'),
    );
    for (const control of controls) {
      const isFree = reaches(control, 'nearest', ({ left, right, top, bottom }) => {
        const [x, y] = [(left + right) / 2, (top + bottom) / 2];
        return [[x, y], [left + 8, y], [right - 8, y], [x, top + 3], [x, bottom - 3]];
      });
      if (!isFree) faults.push(`${nameOf(control)} is out of reach`);
    }
    const readable = document.querySelectorAll(
      '.clouds-panel h1, .cloud-top b, .cloud-top-sentence, .explanation p, .place-note h2, .place-note p, main [role="alert"]',
    );
    for (const text of [...readable].filter((text) => isShown(text) && text.textContent)) {
      // The ends of its first and its last line: a round corner of its box is not covered.
      const endsOf = (line: 0 | -1) => (): [number, number][] => {
        const range = document.createRange();
        range.selectNodeContents(text);
        const { left, right, top, bottom } = [...range.getClientRects()].at(line)!;
        return [[left + 3, (top + bottom) / 2], [right - 3, (top + bottom) / 2]];
      };
      // The explanation also scrolls by itself.
      text.scrollTop = 0;
      let isFree = reaches(text, 'start', endsOf(0));
      text.scrollTop = text.scrollHeight;
      isFree &&= reaches(text, 'end', endsOf(-1));
      if (!isFree) faults.push(`${nameOf(text)} cannot be read whole`);
    }

    for (const element of document.querySelectorAll('main *')) if (element.scrollTop) element.scrollTop = 0;
    for (const [element, scrollTop] of scrolled) element.scrollTop = scrollTop;
    return faults;
  });

/** Checks that no part covers another or leaves the screen. */
const expectFree = (page: Page, what: string) =>
  expect.soft.poll(() => faultsOf(page), { message: what, timeout: patience / 3 }).toEqual([]);

/** Where the valley lies on a photo of the map, in its pixels, and which of them belong to it. */
async function valleyOn(photo: string) {
  const { data, width, height } = await pixelsOf(photo);
  const isValley = (at: number) => !(data[at * 3]! < 60 && data[at * 3 + 1]! < 60 && data[at * 3 + 2]! > 190);
  const [rows, across] = [new Array<number>(height).fill(0), new Array<number>(width).fill(0)];
  for (let at = 0; at < width * height; at++) {
    if (!isValley(at)) continue;
    rows[Math.floor(at / width)]!++;
    across[at % width]!++;
  }
  return {
    data,
    isValley,
    pixels: rows.reduce((sum, count) => sum + count),
    // A single summit is not yet the valley.
    top: rows.findIndex((count) => count > width / 20),
    bottom: rows.findLastIndex((count) => count > 0) + 1,
    left: across.findIndex((count) => count > 0),
    right: across.findLastIndex((count) => count > 0) + 1,
  };
}

/** The share of the valley on the screen that lies under the panel. */
async function underPanel(page: Page, { data, isValley, pixels }: Awaited<ReturnType<typeof valleyOn>>) {
  const main = await boxOf(page.locator('main'));
  const panel = await boxOf(page.locator('.clouds-panel'));
  const [left, top] = [panel.x - main.x, panel.y - main.y];
  let under = 0;
  for (let at = 0; at < data.length / 3; at++) {
    const [x, y] = [at % main.width, Math.floor(at / main.width)];
    if (isValley(at) && x > left && x < left + panel.width && y > top && y < top + panel.height) under++;
  }
  return under / pixels;
}

/** The share of the valley that looks different on a photo with the clouds at the very bottom, so the clouds. */
async function cloudsOn(photo: string, without: string) {
  const [one, other] = [await valleyOn(photo), await valleyOn(without)];
  let clouds = 0;
  for (let at = 0; at < one.data.length / 3; at++) {
    if (one.isValley(at) && [0, 1, 2].some((c) => Math.abs(one.data[at * 3 + c]! - other.data[at * 3 + c]!) > 12)) clouds++;
  }
  return clouds / one.pixels;
}

const opening = 1500;

test('it works as one page', { tag: '@phone' }, async ({ page }) => {
  const { cloudTop, explanation, map: ofMap, note: ofNote } = it.clouds;
  const cross = noteOf(page).getByRole('button', { name: ofNote.close, exact: true });
  const openNote = async () => {
    await expect(button(page, 'Cervino')).toBeVisible();
    const name = (await namesOn(page)).find(({ name }) => name === 'Cervino')!;
    await page.touchscreen.tap((name.left + name.right) / 2, (name.top + name.bottom) / 2);
    await expect(noteOf(page)).toBeVisible();
    await settle(page);
  };
  const openExplanation = async () => {
    await button(page, explanation.button).click();
    await expect(explanationOf(page)).toBeVisible();
    await settle(page);
  };

  await withoutTransitions(page);
  await followFrames(page);
  /** Waits for the map and its names, which can come later. */
  const expectNames = async () => {
    await expectMap(page);
    await expect(button(page, 'Cervino')).toBeVisible();
    await settle(page);
  };
  await page.goto('/it/mer-de-nuages/');
  await expectNames();

  /** The share of the valley under clouds in the opening view. */
  let covered: number;
  let withoutClouds: string;
  await test.step('it opens at 1,500 m with the whole valley in the free space, and clouds in it', async () => {
    await expectTop(page, opening);
    let photo = '';
    for (const size of [...betweenBars, phone]) {
      await resize(page, size);
      const what = `at ${size.width} x ${size.height}`;
      photo = await photograph(page, 'canvas.map');
      const { y: mainTop } = await boxOf(page.locator('main'));
      const header = await boxOf(page.locator('.home'));
      const from = header.y + header.height - mainTop;
      const to = (await boxOf(page.locator('.clouds-panel'))).y - mainTop;
      const { left, right, top, bottom } = await valleyOn(photo);
      expect.soft(bottom, `the lower edge of the valley, over the panel at ${to}, ${what}`).toBeLessThanOrEqual(to);
      expect.soft(top, `the upper edge of the valley, in the upper third from ${from} to ${to}, ${what}`).toBeLessThan(from + (to - from) / 3);
      expect.soft(top, `the upper edge of the valley, under the way back, ${what}`).toBeGreaterThanOrEqual(from);
      expect.soft(left, `the western edge of the valley, ${what}`).toBeGreaterThan(0);
      expect.soft(right, `the eastern edge of the valley, ${what}`).toBeLessThan(size.width);
      expect.soft(right - left, `the width of the valley, ${what}`).toBeGreaterThan(size.width / 2);
      expect.soft((await namesOn(page)).map(({ name }) => name), what).toContain('Cervino');
    }
    await setTop(page, 300);
    withoutClouds = await photograph(page, 'canvas.map');
    covered = await cloudsOn(photo, withoutClouds);
    expect.soft(covered, 'the share of clouds').toBeGreaterThan(0.1);
  });

  const some = [cervino, columns.name.indexOf('Aosta')].map((row) => ({ x: columns.x[row]!, y: columns.y[row]! }));
  /** Where two places stand, which tells the view. */
  const spots = () => spotsOf(page, some);
  const expectSpots = async (start: Awaited<ReturnType<typeof spots>>) => {
    for (const [at, [x, y]] of (await spots()).entries()) {
      expect.soft(Math.hypot(x - start[at]![0], y - start[at]![1]), 'pixels from the opening view').toBeLessThan(1);
    }
  };

  /** In a low window the whole valley lies beside the panel. */
  const expectBesidePanel = async ({ width, height }: typeof lowWindow) => {
    const valley = await valleyOn(await photograph(page, 'canvas.map'));
    const at = `at ${width} x ${height}`;
    expect.soft(await underPanel(page, valley), `the share under the panel, ${at}`).toBeLessThan(0.03);
    expect.soft([valley.left > 0, valley.right < width], `both sides of the valley, ${at}`).toEqual([true, true]);
    expect.soft(valley.right - valley.left, `the width of the valley, ${at}`).toBeGreaterThan(width / 3);
  };

  await test.step('turned on its side the phone shows the valley beside the panel, and turned back as before', async () => {
    const start = await spots();
    await resize(page, phoneOnItsSide);
    await expectFree(page, 'on its side');
    await expectBesidePanel(phoneOnItsSide);
    expect.soft((await namesOn(page)).map(({ name }) => name), 'names on its side').toContain('Cervino');

    // From close by Aosta can go to the buttons of the map, where no name stands otherwise.
    const spotOf = async () => (await spots())[1]!;
    await page.mouse.move(...(await spotOf()));
    await page.mouse.wheel(0, -2000);
    // The wheel does not wait until the page has heard of it.
    await expect.poll(async () => Math.abs((await spots())[0]![0] - (await spotOf())[0])).toBeGreaterThan(phoneOnItsSide.width);
    await settle(page);
    const { x, y, height } = await boxOf(button(page, ofMap.farther));
    const wanted = [x - 10, y + height / 2] as const;
    await page.mouse.move(...(await spotOf()));
    await page.mouse.down();
    await page.mouse.move(...wanted, { steps: 2 });
    await page.mouse.up();
    await settle(page);
    const [across, down] = await spotOf();
    expect.soft(Math.hypot(across - wanted[0], down - wanted[1]), 'pixels from Aosta to there').toBeLessThan(20);
    expect.soft(await coveredNames(page)).toEqual([]);
    await button(page, ofMap.wholeValley).click();
    await resize(page, phone);
    await expectSpots(start);
  });

  await test.step('on a desktop too the clouds in the valleys show', async () => {
    await resize(page, desktop);
    const without = await photograph(page, 'canvas.map');
    await setTop(page, opening);
    const photo = await photograph(page, 'canvas.map');
    const valley = await valleyOn(photo);
    expect.soft(await underPanel(page, valley), 'the share under the panel').toBeLessThan(0.03);
    expect.soft([valley.left > 0, valley.right < desktop.width], 'both sides of the valley').toEqual([true, true]);
    expect.soft(valley.right - valley.left, 'the width of the valley').toBeGreaterThan(desktop.width / 2);
    expect.soft(await cloudsOn(photo, without), 'the share of clouds').toBeGreaterThan(0.1);
    await resize(page, phone);
  });

  let top: number;
  await test.step('the slider changes the clouds, the names and the sentence together', async () => {
    const before = await namesOn(page);
    const box = await boxOf(sliderOf(page));
    await page.mouse.move(box.x + box.width * 0.27, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.53, box.y + box.height / 2, { steps: 3 });
    await page.mouse.up();
    top = Number(await sliderOf(page).inputValue());
    expect(top).toBeGreaterThan(2300);
    expect(top).toBeLessThan(3300);
    await expectTop(page, top);
    await settle(page);

    const share = await cloudsOn(await photograph(page, 'canvas.map'), withoutClouds);
    expect.soft(share, 'the share of clouds').toBeGreaterThan(covered + 0.1);
    const names = (await namesOn(page)).map(({ name }) => name);
    expect.soft(names).toContain('Cervino');
    expect.soft(names.filter((name) => heightOf(name) <= top), 'names under the clouds').toEqual([]);
    expect.soft(before.filter(({ name }) => heightOf(name) <= top).length, 'names that went').toBeGreaterThan(0);
  });

  await test.step('the buttons of the map come closer, go farther and go back to the whole valley', async () => {
    const press = async (name: string) => {
      await button(page, name).click();
      await settle(page);
      const [[x, y], [x2, y2]] = (await spots()) as [[number, number], [number, number]];
      return Math.hypot(x - x2, y - y2);
    };
    // By key they come before the names, of which there are many.
    await button(page, explanation.button).focus();
    await page.keyboard.press(tabKey(page));
    await expect(button(page, ofMap.closer)).toBeFocused();

    const start = await spots();
    const close = await press(ofMap.closer);
    const closest = await press(ofMap.closer);
    expect.soft(closest / close, 'closer').toBeGreaterThan(1.2);
    expect.soft((await press(ofMap.farther)) / closest, 'farther').toBeLessThan(1 / 1.2);
    // So close that one step farther does not show the whole valley.
    await press(ofMap.closer);
    await press(ofMap.wholeValley);
    await expectSpots(start);
  });

  await test.step('a tap on a name presses nothing in the note that opens under the finger', async () => {
    await resize(page, lowPhone);
    const note = page.locator('.place-note');
    const link = note.getByRole('link', { name: ofNote.card, exact: true });
    // Only to learn where the link comes to lie.
    await page.locator('.map-labels > button').first().dispatchEvent('click');
    const { x, y, width, height } = await boxOf(link);
    await note.getByRole('button', { name: ofNote.close, exact: true }).click();
    await expect(note).toHaveCount(0);
    await settle(page);
    const under = (await namesOn(page))
      .map(({ name, left, top, right, bottom }) => ({ name, at: [(left + right) / 2, (top + bottom) / 2] as const }))
      .find(({ at }) => at[0] > x && at[0] < x + width && at[1] > y && at[1] < y + height)!;
    await page.evaluate(() => {
      addEventListener('click', ({ target }) => (document.body.dataset.pressed = (target as Element).outerHTML), { once: true });
    });
    await page.touchscreen.tap(...under.at);
    await expect(note.getByRole('heading', { name: under.name, exact: true })).toBeVisible();
    await settle(page);
    const isUnder = await link.evaluate((link, [x, y]) => link.contains(document.elementFromPoint(x, y)), under.at);
    expect(isUnder, 'the link lies under the finger').toBe(true);
    expect.soft(await page.evaluate(() => document.body.dataset.pressed), 'what the tap pressed').toBeUndefined();
    await note.getByRole('button', { name: ofNote.close, exact: true }).click();
    await resize(page, phone);
  });

  await test.step('a screen reader finds the button "Cervino", and a tap on it opens its note, over which no name stays', async () => {
    await openNote();
    await expect(noteOf(page)).toContainText(ofNote.height.replace('{height}', written('it', columns.height[cervino]!)));
    expect.soft(await coveredNames(page)).toEqual([]);
    await expectFree(page, 'with the note');
  });

  await test.step('one press on the button that moves the clouds changes its name and leaves the explanation open', async () => {
    await openExplanation();
    for (const [name, next] of [[cloudTop.move, cloudTop.pause], [cloudTop.pause, cloudTop.move]] as const) {
      await button(page, name).click();
      await expect(button(page, next)).toBeVisible();
      await expect(explanationOf(page)).toBeVisible();
    }
    await settle(page);
  });

  await test.step('no part covers another or leaves the screen, with the note and the explanation open', async () => {
    const sizes = [[phone], [desktop], [lowWindow], [phoneOnItsSide], [enlarged], [lowPhone], [lowPhone, '200%']] as const;
    for (const [size, letters = ''] of sizes) {
      await setLetters(page, letters);
      await resize(page, size);
      await expect(noteOf(page)).toBeVisible();
      await expect(explanationOf(page)).toBeVisible();
      const what = `${size.width} x ${size.height}, letters ${letters || '100%'}`;
      await expectFree(page, what);
      // Wider than a small screen, as a large phone on its side is.
      if (size === lowWindow) await expectBesidePanel(size);
      if (size === lowWindow || size === phoneOnItsSide) {
        const [panel, note] = [await boxOf(page.locator('.clouds-panel')), await boxOf(noteOf(page))];
        expect.soft(note.x, `the note beside the panel, ${what}`).toBeGreaterThanOrEqual(panel.x + panel.width);
      }
      await expect.soft.poll(() => coveredNames(page), { message: `names, ${what}`, timeout: patience / 3 }).toEqual([]);
    }
    await setLetters(page, '');
    await resize(page, lowPhone);
  });

  await test.step('one press on the cross closes the note, also on a low phone', async () => {
    await cross.click();
    await expect(noteOf(page)).toHaveCount(0);
    await expectFree(page, 'without the note');
  });

  await test.step('on a phone on its side the explanation leaves its button in sight', async () => {
    await resize(page, phone);
    // The press on the cross may have closed it already.
    await page.keyboard.press('Escape');
    await expect(explanationOf(page)).toBeHidden();
    await openNote();
    await resize(page, phoneOnItsSide);
    await openExplanation();
    await expect.soft(button(page, explanation.button)).toBeInViewport({ ratio: 1 });
  });

  await test.step('Escape closes the explanation first and the note second', async () => {
    await page.keyboard.press('Escape');
    await expect(explanationOf(page)).toBeHidden();
    await expect(noteOf(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(noteOf(page)).toHaveCount(0);
  });

  await test.step('the address keeps the cloud top, also in another language', async () => {
    await page.setViewportSize(phone);
    await expect(page).toHaveURL(new RegExp(`/it/mer-de-nuages/#${top}$`));
    await page.getByRole('navigation').getByRole('link', { name: fr.frame.languageName, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/fr/mer-de-nuages/#${top}$`));
    await expectTop(page, top, 'fr');
    await expectNames();
    const names = (await namesOn(page)).map(({ name }) => name);
    expect.soft(names.filter((name) => heightOf(name) <= top), 'names under the clouds').toEqual([]);
  });

  /** The page says so in a message, and the slider still changes the sentence, from the cloud top of the address on. */
  const expectMessage = async (message: string) => {
    const alert = page.getByRole('alert').filter({ hasText: /./ });
    await expect(alert).toHaveText(message);
    await expect(alert).toBeInViewport({ ratio: 1 });
    await expectFree(page, message);
  };
  const expectSliderToWork = async () => {
    await expectTop(page, top, 'fr');
    await sliderOf(page, 'fr').press('ArrowRight');
    await expectTop(page, top + 10, 'fr');
    // For the next page that is opened.
    await sliderOf(page, 'fr').press('ArrowLeft');
    await expect(page).toHaveURL(new RegExp(`#${top}$`));
  };
  /** Opens the page again, and passes over the pauses between its requests. */
  const reloadUntil = async (count: () => number) => {
    await page.reload();
    await expect(async () => {
      await page.clock.fastForward(4000);
      expect(count()).toBeGreaterThanOrEqual(5);
    }).toPass({ timeout: patience, intervals: [50] });
  };

  await page.clock.install();
  await test.step('when the heights do not load, the page says so and the sentence still follows the slider', async () => {
    let requests = 0;
    await page.route('**/data/raised-heights.bin', (route) => {
      requests++;
      return route.abort();
    });
    await reloadUntil(() => requests);
    await expectSliderToWork();
    await expectMessage(fr.clouds.map.failed);
  });

  await page.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type === 'webgl2' ? null : (getContext as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof getContext;
  });
  await test.step('without WebGL2 too, and the message leaves the other parts free', async () => {
    await page.reload();
    await expectSliderToWork();
    await expectMessage(fr.clouds.map.notAvailable);
    await button(page, fr.clouds.explanation.button).click();
    for (const [size, letters = ''] of [[phoneOnItsSide], [enlarged], [lowPhone], [lowPhone, '200%']] as const) {
      await page.setViewportSize(size);
      await setLetters(page, letters);
      await expectFree(page, `with the message and the explanation, ${size.width} x ${size.height}, letters ${letters || '100%'}`);
    }
    await page.setViewportSize(phone);
  });

  await test.step('when the places do not load, the page says so', async () => {
    let requests = 0;
    await page.route('**/data/above.json', (route) => {
      requests++;
      return route.abort();
    });
    await reloadUntil(() => requests);
    await expectMessage(fr.clouds.failed);
    await expect(sliderOf(page, 'fr')).toHaveValue(`${top}`);
  });
});
