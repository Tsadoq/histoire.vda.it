import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import type { Box } from '../../src/hours/labels';
import { bestMoment, clockText, dayOf, horizonAt, inSentence, inSky, momentOf, readDay, sunAt, sunText } from '../../src/hours/sun';
import { placeIds, type Place, type PlaceId } from '../../src/hours/types';
import { written as inDigits } from '../../src/number';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const placeOf = (id: PlaceId): Place => read(`public/data/hours/${id}.json`);
const aosta = placeOf('aosta');
/** Right ascension, declination and magnitude of one star after the other. */
const starFile: number[] = read('src/hours/stars.json');

const peakOf = (place: Place, id: string) => place.hourPeaks.find((peak) => peak.id === id)!;
const emilius = peakOf(aosta, 'vda-01160');
const beccaDiNona = peakOf(aosta, 'vda-00156');
const saintPierre = placeOf('saint-pierre');
const grivola = peakOf(saintPierre, 'vda-00174');

const texts = it.hours;
const desktop = { width: 1440, height: 900 };
const tablets = [
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
];
const phones = [
  { width: 390, height: 844 },
  // The same phone with the bars of the browser.
  { width: 390, height: 664 },
];

/** A text on a canvas, with the point that it was written at, in shares of the canvas. */
interface Written extends Box {
  text: string;
  x: number;
  y: number;
  /** 1 for a text that has not begun to fade. */
  strength: number;
}

declare global {
  /** The texts of the last drawing of each canvas. */
  var written: Map<HTMLCanvasElement, Written[]>;
}

/** Notes what the page writes on its canvases, which no element holds. The page draws as it does without. */
const listen = () => {
  const pens = CanvasRenderingContext2D.prototype;
  const { clearRect, fillText } = pens;
  window.written = new Map();
  pens.clearRect = function (...box) {
    written.set(this.canvas, []);
    clearRect.apply(this, box);
  };
  pens.fillText = function (text, x, y, ...rest) {
    const { width, height } = this.canvas;
    const size = this.measureText(text);
    const at = (x: number, y: number) => {
      const point = this.getTransform().transformPoint({ x, y });
      return [point.x / width, point.y / height] as const;
    };
    const [left, top] = at(x - size.actualBoundingBoxLeft, y - size.actualBoundingBoxAscent);
    const [right, bottom] = at(x + size.actualBoundingBoxRight, y + size.actualBoundingBoxDescent);
    const [anchorX, anchorY] = at(x, y);
    written.get(this.canvas)?.push({ text, left, top, right, bottom, x: anchorX, y: anchorY, strength: this.globalAlpha });
    fillText.call(this, text, x, y, ...rest);
  };
};

/** The names of the peaks and the directions over the mountains, in pixels on the page. */
const lettersOf = (page: Page) =>
  page.evaluate(() =>
    [...written].flatMap(([canvas, texts]) => {
      if (!canvas.isConnected) return [];
      const { left: x, top: y, width, height } = canvas.getBoundingClientRect();
      return texts.map(({ text, strength, ...at }): Written => ({
        ...{ text, strength },
        ...{ left: x + at.left * width, right: x + at.right * width, x: x + at.x * width },
        ...{ top: y + at.top * height, bottom: y + at.bottom * height, y: y + at.y * height },
      }));
    }),
  );

interface Part extends Box {
  part: string;
  isInPanel: boolean;
  /** On the screen as a whole, and not faded. */
  isWhole: boolean;
}

/** The parts of the page, each with the box that it fills. */
async function partsOf(page: Page): Promise<Part[]> {
  const boxesOf = page.evaluate(() => {
    const inPanel = ['.places', '.hour-peaks', '.days', '.other-day', '.play', '.slider'];
    const inHead = ['h1', '.clocks p:first-child', '.clocks p:last-child', '.says', '.way-out button'];
    const others = ['.home', '.note section', '.panel', '.turn.east', '.turn.west', '.back-to-sun'];
    /** The boxes of the lines, which are shorter than their element. */
    const linesOf = (element: Element) => {
      const lines: DOMRect[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (walker.nextNode()) {
        range.selectNodeContents(walker.currentNode);
        if (element.checkVisibility({ visibilityProperty: true })) lines.push(...range.getClientRects());
      }
      return lines;
    };
    return [...inPanel, ...inHead, ...others].flatMap((part) => {
      const element = document.querySelector(part);
      if (!element) return [];
      const isText = inHead.includes(part) && !element.matches('button');
      return (isText ? linesOf(element) : [element.getBoundingClientRect()]).flatMap(({ left, top, right, bottom }) =>
        // Hidden, as the sentence can be on a phone.
        right > left && bottom > top ? [{ part, isInPanel: inPanel.includes(part), left, top, right, bottom }] : [],
      );
    });
  });
  const { width, height } = page.viewportSize()!;
  const [boxes, drawn] = await Promise.all([boxesOf, lettersOf(page)]);
  const letters = drawn.map(({ text, x, y, ...box }) => ({ ...box, part: `"${text}"`, isInPanel: false }));
  return [...boxes.map((box) => ({ ...box, strength: 1 })), ...letters].map(({ strength, ...box }) => ({
    ...box,
    isWhole: strength === 1 && box.left >= 0 && box.right <= width && box.top >= 0 && box.bottom <= height,
  }));
}

/** The parts of the page, once two frames in a row have the same boxes and texts. */
async function settled(page: Page) {
  // In one call, since each call takes long on a slow computer.
  await page.evaluate(async () => {
    const drawn = () => {
      const boxes = [...document.querySelectorAll('body *')].map((element) => element.getBoundingClientRect());
      return JSON.stringify([boxes, ...written.values()]);
    };
    let [before, now] = ['', drawn()];
    while (now !== before) {
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 30)));
      [before, now] = [now, drawn()];
    }
  });
  return partsOf(page);
}

/** What the note may lie on on a phone, as on the approved page: the first rows of the panel, and the foot of the mountains. */
const underNote = new Set([
  ...['.panel', '.places', '.other-day', '.hour-peaks', '.turn.east', '.turn.west'],
  ...Object.values(texts.view.compass).map((word) => `"${word}"`),
]);

/** Each pair of parts of which one covers the other. */
function covered(page: Page, parts: Part[], shown?: Place) {
  const { width } = page.viewportSize()!;
  const [isPhone, isTablet] = [width <= 760, width > 760 && width <= 1120];
  // On a tablet the note may lie on the names of the peaks without an hour.
  const otherNames = new Set(shown?.others.map(({ name }) => `"${name}"`));
  return parts.flatMap((one, number) =>
    parts.slice(number + 1).flatMap((other) => {
      const across = Math.min(one.right, other.right) - Math.max(one.left, other.left);
      const down = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
      // The lines of one part may touch.
      if (across < 1 || down < 1 || one.part === other.part) return [];
      const both = [one, other];
      if (both.some(({ part }) => part === '.panel') && both.some(({ isInPanel }) => isInPanel)) return [];
      const mayLie = isPhone ? underNote : isTablet ? otherNames : undefined;
      if (both.some(({ part }) => part === '.note section') && both.some(({ part }) => mayLie?.has(part))) return [];
      return [`${one.part} and ${other.part}, ${Math.round(across)} x ${Math.round(down)}`];
    }),
  );
}

/** Both lines of the names of the hour peaks that do not stand whole over the mountains. */
function missing(parts: Part[], { hourPeaks }: Place, language: 'it' | 'fr') {
  const { hourWords, view } = { it, fr }[language].hours;
  const lines = hourPeaks.flatMap(({ name, hour, height }) => {
    const under = view.underName.replace('{hour}', hourWords[`${hour}` as keyof typeof hourWords].name);
    return [name, under.replace('{height}', inDigits(language, height))];
  });
  return lines.filter((line) => !parts.some(({ part, isWhole }) => part === `"${line}"` && isWhole));
}

/** The lines of the head that the red disc touches. */
const inSun = (parts: Part[], disc?: Box) =>
  parts.flatMap(({ part, left, top, right, bottom }) => {
    if (!disc || !/^(h1|\.clocks|\.says|")/.test(part)) return [];
    const isApart = right - disc.left < 1 || disc.right - left < 1 || bottom - disc.top < 1 || disc.bottom - top < 1;
    return isApart ? [] : [part];
  });

/**
 * How many pixels the turn buttons are from their place over the panel. The view puts them there with each drawing, so
 * after a change of size they are elsewhere as long as the picture is still that of the size before.
 */
function besidePlace(page: Page, parts: Part[]) {
  const topOf = (name: string) => parts.find(({ part }) => part === name)?.top ?? NaN;
  const place = page.viewportSize()!.width <= 760 ? 86 : 94;
  return Math.round(topOf('.panel') - topOf('.turn.east') - place);
}

/** What the page has at every moment. */
const always = [
  ...['h1', '.clocks p:first-child', '.clocks p:last-child', '.home', '.turn.east', '.turn.west'],
  ...['.panel', '.places', '.hour-peaks', '.days', '.other-day', '.play', '.slider'],
];

interface Looked {
  sizes: typeof phones;
  /** What the page has at this moment too. */
  also?: string[];
  /** The place whose hour peaks must have their names. */
  named?: Place;
  language?: 'it' | 'fr';
}

/** Looks at the page in some sizes: its parts are there and none covers another. A slow computer has a moment to draw them. */
async function look(page: Page, what: string, { sizes, also = [], named, language = 'it' }: Looked) {
  for (const size of sizes) {
    await page.setViewportSize(size);
    const faults = async () => {
      const parts = await settled(page);
      const beside = besidePlace(page, parts);
      return {
        drawnForOtherSize: beside ? [`turn buttons ${beside} px beside their place`] : [],
        absent: [...always, ...also].filter((name) => !parts.some(({ part }) => part === name)),
        cut: parts.filter(({ part, isWhole }) => part === '.slider' && !isWhole),
        covered: covered(page, parts, named),
        withoutName: named ? missing(parts, named, language) : [],
        // Who turns the view away can bring the sun under the head.
        inSun: tablets.includes(size) && !also.includes('.back-to-sun') ? inSun(parts, await discOf(page)) : [],
      };
    };
    const until = Date.now() + 2000;
    let found = await faults();
    while (Object.values(found).flat().length && Date.now() < until) found = await faults();
    const none = { drawnForOtherSize: [], absent: [], cut: [], covered: [], withoutName: [], inSun: [] };
    expect.soft(found, `${what}, ${size.width} x ${size.height}`).toEqual(none);
  }
}

/** Where the view looks, by two directions that stand under the mountains. */
async function sightOf(page: Page) {
  const letters = await lettersOf(page);
  const { northEast, east, southEast, south, southWest, west, northWest } = texts.view.compass;
  const [first, second] = [northEast, east, southEast, south, southWest, west, northWest].flatMap((word, number) => {
    const letter = letters.find(({ text }) => text === word);
    return letter ? [{ x: letter.x, bearing: 45 * (number + 1) }] : [];
  });
  const scale = (second!.x - first!.x) / (second!.bearing - first!.bearing);
  return { scale, toX: (bearing: number) => first!.x + (bearing - first!.bearing) * scale };
}

/** The red disc in the sky: its middle and its edges on the page, and where the mountains begin in that column. */
const discOf = (page: Page) =>
  page.evaluate(() => {
    const [sky, mountains] = ['sky', 'mountains'].map((name) => document.querySelector<HTMLCanvasElement>(`canvas.${name}`)!);
    const { width, height } = sky!;
    const { data } = sky!.getContext('2d')!.getImageData(0, 0, width, height);
    const [columns, rows]: [number[], number[]] = [[], []];
    for (let at = 0; at < data.length; at += 4) {
      if (data[at]! - data[at + 1]! < 150 || data[at]! - data[at + 2]! < 120) continue;
      columns.push((at / 4) % width);
      rows.push(Math.floor(at / 4 / width));
    }
    if (!columns.length) return undefined;
    // A loop, since so many numbers are too many arguments.
    const edges = (values: number[]) => [
      values.reduce((least, value) => Math.min(least, value)),
      values.reduce((most, value) => Math.max(most, value)) + 1,
    ] as const;
    const [[left, right], [top, bottom]] = [edges(columns), edges(rows)];
    const [column, row] = [(left + right) / 2, (top + bottom) / 2];
    const ridge = mountains!.getContext('2d')!.getImageData(Math.floor(column), 0, 1, height).data;
    const first = Array.from({ length: height }, (_, row) => ridge[row * 4 + 3]!).findIndex((alpha) => alpha > 127);
    const box = sky!.getBoundingClientRect();
    const down = (row: number) => box.top + (row / height) * box.height;
    const across = (column: number) => box.left + (column / width) * box.width;
    return {
      ...{ x: across(column), y: down(row), ridge: down(first) },
      ...{ left: across(left), right: across(right), top: down(top), bottom: down(bottom) },
    };
  });

const slider = (page: Page, language: 'it' | 'fr' = 'it') =>
  page.getByRole('slider', { name: { it, fr }[language].hours.slider.label });
/** The sun at the day and the minute that the controls show. */
async function sunNow(page: Page) {
  const day = await page.getByLabel(texts.days.other).inputValue();
  const moment = momentOf(day, Number(await slider(page).inputValue()));
  return { day, moment, ...sunAt(moment, aosta) };
}

/** Waits for the red disc at a bearing, and gives it with the scale of the view. */
async function discAt(page: Page, bearing: () => Promise<number>) {
  let found: { x: number; y: number; ridge: number; scale: number };
  await expect(async () => {
    const [disc, { scale, toX }] = [await discOf(page), await sightOf(page)];
    expect(disc, 'a red disc in the sky').toBeDefined();
    expect(Math.abs(disc!.x - toX(await bearing())) / scale, 'degrees beside its place').toBeLessThan(0.6);
    expect(disc!.y, 'over the mountains').toBeLessThan(disc!.ridge);
    found = { ...disc!, scale };
  }).toPass({ timeout: 20_000 });
  return found!;
}

// Its many looks at the page take longer than the usual limit on a busy computer.
test.describe.configure({ timeout: 120_000 });
test.use({ timezoneId: 'America/New_York' });

test('it works as one page', async ({ page }) => {
  const note = page.locator('.note');
  const headingOf = (name: string) => note.getByRole('heading', { name, exact: true });
  const close = note.getByRole('button', { name: texts.note.close });
  const today = page.getByRole('button', { name: texts.today.button, exact: true });
  const clocks = page.locator('.clocks p');
  const place = (label: string) => page.getByRole('combobox', { name: label });

  // 20:00 in Aosta.
  await page.clock.setFixedTime('2026-12-21T19:00:00Z');
  await page.addInitScript(listen);
  await page.setViewportSize(desktop);
  await page.goto('/it/heure-sur-les-montagnes/');

  /** How far down the page the horizon lies: the same on each day. */
  let horizon: number;
  await test.step('it opens at 11:00 sun time with the sun over Becca di Nona and its note open', async () => {
    await expect(headingOf(beccaDiNona.name)).toBeVisible();
    await expect(note).toContainText(texts.notes.aosta[beccaDiNona.id as 'vda-00156']);
    await expect(page.locator('.times p').filter({ hasText: texts.times.sun })).toContainText('11:00');
    const { day, moment } = await sunNow(page);
    expect(day.slice(0, 4)).toBe('2026');
    await expect(page.locator('.times p').filter({ hasText: texts.times.clock })).toContainText(clockText(moment));

    const disc = await discAt(page, async () => beccaDiNona.bearing);
    horizon = disc.y + sunAt(moment + 30_000, aosta).angle * disc.scale;
    expect(Math.abs((horizon - disc.ridge) / disc.scale - beccaDiNona.angle), 'the picture has the peak there').toBeLessThan(0.5);
  });

  await test.step('no part covers another, on a desktop and after a change to the size of a phone', async () => {
    const all = [desktop, ...tablets, ...phones];
    for (const id of placeIds) {
      const here = placeOf(id);
      const { name } = here.hourPeaks.at(-1)!;
      // In the other places the view looks past the hour peaks at 20:00.
      const hasPeakAtNight = ['saint-vincent', 'pallusieux'].includes(id);
      await page.setViewportSize(desktop);
      // The page has opened in Aosta.
      if (id !== 'aosta') await place(texts.places.label).selectOption(id);
      await expect(headingOf(name)).toBeVisible();
      await look(page, `${id} with the note`, { sizes: all, also: ['.note section'], named: here });
      // As a phone opens the page.
      await close.click();
      await expect(note.getByRole('heading')).toBeHidden();
      await look(page, `${id} without a note`, { sizes: [desktop, ...phones], also: ['.says'], named: here });

      if (id === 'aosta') {
        await page.getByRole('button', { name: texts.view.west }).click();
        await look(page, `${id} beside the sun`, { sizes: all, also: ['.back-to-sun'] });
        await page.getByRole('button', { name: texts.view.backToSun }).click();
      }
      // With large letters the second line of these two names is longer than half a phone is wide.
      if (hasPeakAtNight) {
        await page.evaluate(() => (document.documentElement.style.fontSize = '20px'));
        for (const size of phones) {
          await page.setViewportSize(size);
          const at = `${id} with large letters, ${size.width} x ${size.height}`;
          await expect.poll(async () => missing(await settled(page), here, 'it'), at).toEqual([]);
          const [clock, sunTime] = [(await clocks.first().boundingBox())!, (await clocks.last().boundingBox())!];
          const isApart = sunTime.y >= clock.y + clock.height - 1 || sunTime.x > clock.x + clock.width + 4;
          expect.soft(isApart, `${at}: the clocks stand apart`).toBe(true);
        }
        await page.evaluate(() => (document.documentElement.style.fontSize = ''));
      }

      const buttons = page.locator('.hour-peaks button');
      await expect(buttons).toHaveCount(here.hourPeaks.length);
      for (const day of ['december', 'equinox', 'june'] as const) {
        await page.getByRole('button', { name: texts.days[day], exact: true }).click();
        if (id === 'aosta') await look(page, `${id} in ${day}`, { sizes: [desktop, ...phones] });
        for (const [number, { name }] of here.hourPeaks.entries()) {
          await buttons.nth(number).click();
          await expect(headingOf(name)).toBeVisible();
          await close.click();
          // On a tablet the left one of two names is near the head, and the sun of these days too.
          const sizes = id === 'aosta' && day !== 'june' ? [...tablets, ...phones] : phones;
          await look(page, `${id} in ${day}, sun at ${name}`, { sizes, also: ['.says'], named: here });
        }
      }

      await today.click();
      const also = ['.says', '.way-out button'];
      await look(page, `${id} at night`, { sizes: [desktop], also });
      await look(page, `${id} at night`, { sizes: phones, also, named: hasPeakAtNight ? here : undefined });
    }
    await page.setViewportSize(desktop);
    await place(texts.places.label).selectOption('aosta');
    await expect(headingOf(beccaDiNona.name)).toBeVisible();
  });

  await test.step('the slider moves the red disc', async () => {
    // With a space for a screen reader.
    await expect(clocks).toHaveText([/^\d+:\d\d \S/, /^\d+:\d\d \S/]);
    await discAt(page, async () => (await sunNow(page)).bearing);
    const from = await sunNow(page);
    const box = (await slider(page).boundingBox())!;
    // Three hours earlier. The middle of the thumb, 28 px wide, goes to the pointer.
    const minute = Number(await slider(page).inputValue()) - 180;
    const at = 14 + ((box.width - 28) * minute) / Number(await slider(page).getAttribute('max'));
    await page.mouse.click(box.x + at, box.y + box.height / 2);
    const to = await sunNow(page);
    expect(Math.abs((from.moment - to.moment) / 60_000 - 180)).toBeLessThan(5);
    expect(to.day).toBe(from.day);
    const besideHeight = async () => {
      const { y, scale } = await discAt(page, async () => to.bearing);
      return Math.abs((horizon - y) / scale - to.angle);
    };
    await expect.poll(besideHeight, 'degrees over or under its place').toBeLessThan(0.6);
    await expect(page.locator('.times p').filter({ hasText: texts.times.clock })).toContainText(clockText(to.moment));
  });

  await test.step('a tap on Mont Emilius in the picture opens its note', async () => {
    await expect(note.getByRole('heading')).toBeHidden();
    const name = (await lettersOf(page)).find(({ text }) => text === emilius.name)!;
    await page.mouse.click((name.left + name.right) / 2, (name.top + name.bottom) / 2);
    await expect(headingOf(emilius.name)).toBeVisible();
    await expect(note).toContainText(texts.notes.aosta[emilius.id as 'vda-01160']);
    await discAt(page, async () => emilius.bearing);
  });

  await test.step('"today" at 20:00 shows stars', async () => {
    await today.click();
    await expect(today).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.times p').filter({ hasText: texts.times.clock })).toContainText('20:00');
    const now = Date.parse('2026-12-21T19:00:00Z');

    await expect(async () => {
      expect(await discOf(page), 'the sun is gone').toBeUndefined();
      const { scale, toX } = await sightOf(page);
      const parts = await partsOf(page);
      const photo = await page.screenshot({ scale: 'css' });
      const { data, info } = await sharp(photo).greyscale().raw().toBuffer({ resolveWithObject: true });
      const light = (x: number, y: number) => data[(Math.round(y) * info.width + Math.round(x)) * info.channels]!;

      const seen: boolean[] = [];
      for (let at = 0; at < starFile.length; at += 3) {
        const [rightAscension, declination, magnitude] = starFile.slice(at, at + 3) as [number, number, number];
        if (magnitude > 4) continue;
        const { bearing, angle } = inSky(now, aosta, rightAscension, declination);
        const [x, y] = [toX(bearing), horizon - angle * scale];
        if (angle < horizonAt(aosta, bearing) + 1.5 || x < 12 || x > desktop.width - 12 || y < 12) continue;
        if (parts.some(({ left, top, right, bottom }) => x > left - 12 && x < right + 12 && y > top - 12 && y < bottom + 12)) continue;
        const around = [light(x - 8, y), light(x + 8, y), light(x, y - 8), light(x, y + 8)].sort((one, other) => one - other)[1]!;
        const own = Math.max(...[-1, 0, 1].flatMap((right) => [-1, 0, 1].map((down) => light(x + right, y + down))));
        seen.push(own - around > 40);
      }
      expect(seen.length, 'bright stars in the free sky').toBeGreaterThan(5);
      expect(seen.filter(Boolean)).toHaveLength(seen.length);
    }).toPass({ timeout: 20_000 });

    // At dusk too the letters over the sky are white, from less than two degrees under the horizon on.
    let minute = 12 * 60;
    while (sunAt(momentOf('2026-12-21', minute), aosta).angle > -4) minute++;
    await slider(page).fill(`${minute}`);
    await expect(page.locator('.times p').filter({ hasText: texts.times.clock })).toContainText(clockText(momentOf('2026-12-21', minute)));
    await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('color', 'rgb(255, 255, 255)');
  });

  await test.step('the language switch keeps Saint-Pierre', async () => {
    await place(texts.places.label).selectOption('saint-pierre');
    await expect(headingOf(grivola.name)).toBeVisible();
    await page.getByRole('navigation').getByRole('link', { name: fr.frame.languageName, exact: true }).click();
    await expect(page).toHaveURL(/\/fr\/heure-sur-les-montagnes\/#lieu=saint-pierre$/);
    await expect(place(fr.hours.places.label)).toHaveValue('saint-pierre');
    await expect(headingOf(grivola.name)).toBeVisible();
    await expect(note).toContainText(fr.hours.notes['saint-pierre'][grivola.id as 'vda-00174']);
    await expect.poll(async () => (await lettersOf(page)).map(({ text }) => text)).toContain(grivola.name);

    // The raw text is compared: `9 h 42` has no-break spaces, so that no line ends inside it.
    const inFrench = (time: string) => inSentence('fr', time);
    const moment = bestMoment(grivola, saintPierre, 2026);
    const { light, passages } = readDay(dayOf(moment), saintPierre);
    const { times, hourPeaks, slider: spoken } = fr.hours;
    const [from, to] = [light[0]![0], light.at(-1)![1]].map((end) => inFrench(clockText(end)));
    const sunlight = (light.length > 1 ? times.lightWithGaps : times.light).replace('{from}', from!).replace('{to}', to!);
    expect.soft(await page.locator('.says').textContent(), 'the sentence about the sunlight').toContain(sunlight);
    const { above, sunTime } = passages[saintPierre.hourPeaks.indexOf(grivola)]!;
    const passage = (above ? hourPeaks.sun : hourPeaks.sunBehind).replace('{time}', inFrench(sunText(sunTime)));
    expect.soft(await page.locator('.hour-peaks button').textContent(), 'the button of the peak').toContain(passage);
    const value = spoken.value
      .replace('{clock}', inFrench(clockText(moment)))
      .replace('{sun}', inFrench(sunText(sunAt(moment, saintPierre).sunTime)));
    expect.soft(await page.getByRole('slider', { name: spoken.label }).getAttribute('aria-valuetext'), 'the spoken value').toBe(value);

    // French names of the hours are longer than some of the Italian ones.
    await place(fr.hours.places.label).selectOption('aosta');
    await expect(headingOf(beccaDiNona.name)).toBeVisible();
    await note.getByRole('button', { name: fr.hours.note.close }).click();
    await expect(note.getByRole('heading')).toBeHidden();
    await look(page, 'aosta in French', { sizes: phones, also: ['.says'], named: aosta, language: 'fr' });
  });
});
