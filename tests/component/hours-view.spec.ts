import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { momentOf, readDay, sunAt } from '../../src/hours/sun';
import type { Peak, Place } from '../../src/hours/types';
import it from '../../src/texts/it.json' with { type: 'json' };
import { getFrame, getState, openParts, setState } from './hours';

const read = (id: string): Place =>
  JSON.parse(readFileSync(new URL(`../../public/data/hours/${id}.json`, import.meta.url), 'utf8'));
const aosta = read('aosta');
const { label, east, west, backToSun } = it.hours.view;

/** The moment at a sun time in Aosta, in hours. */
function atSunTime(day: string, hours: number) {
  const noon = momentOf(day, 12 * 60);
  return noon + (hours - sunAt(noon, aosta).sunTime) * 3_600_000;
}

/** Waits until the view has drawn itself with this bearing in the middle. */
const expectCentre = (page: Page, bearing: number) =>
  expect(async () => expect((await getFrame(page)).centre).toBeCloseTo(bearing, 1)).toPass({ timeout: 5000 });

/** Where a point of the sky must be on the page, by the scale that the view gives. */
async function spotOf(page: Page, { bearing, angle }: { bearing: number; angle: number }) {
  const { pixelsPerDegree, centre, horizon, width } = await getFrame(page);
  const view = (await page.locator('.view').boundingBox())!;
  return { x: view.x + width / 2 + (bearing - centre) * pixelsPerDegree, y: view.y + horizon - angle * pixelsPerDegree };
}

/** The red mark that the visitor sees around a point: how far its middle lies from there, and its form. */
async function redMark(page: Page, spot: { x: number; y: number }) {
  const reach = 20;
  const size = 2 * reach + 1;
  const [left, top] = [Math.round(spot.x) - reach, Math.round(spot.y) - reach];
  const photo = await page.screenshot({ clip: { x: left, y: top, width: size, height: size }, scale: 'css' });
  const data = await sharp(photo).removeAlpha().raw().toBuffer();
  const isRed = (column: number, row: number) => {
    const [red, green, blue] = data.subarray((row * size + column) * 3);
    return red! - green! > 100 && red! - blue! > 80;
  };

  const cells = Array.from({ length: size * size }, (_, cell) => [cell % size, Math.floor(cell / size)] as const);
  const red = cells.filter(([column, row]) => isRed(column, row));
  if (!red.length) return { off: Infinity, filled: 0, dashes: 0 };
  // A line may lead from the sun down to a peak, so its lower edge says nothing.
  const columns = red.map(([column]) => column);
  const [from, to] = [Math.min(...columns), Math.max(...columns) + 1];
  const radius = (to - from) / 2;
  const [x, y] = [(from + to) / 2, Math.min(...red.map(([, row]) => row)) + radius];

  const fromMiddle = ([column, row]: readonly [number, number]) => Math.hypot(column + 0.5 - x, row + 0.5 - y);
  const inner = cells.filter((cell) => fromMiddle(cell) < radius * 0.6);
  // Once around the edge, in steps of 5 degrees.
  const around = Array.from({ length: 72 }, (_, step) => {
    const turn = (step * Math.PI) / 36;
    return red.some(([column, row]) => {
      const [across, down] = [column + 0.5 - x, row + 0.5 - y];
      const depth = across * Math.cos(turn) + down * Math.sin(turn);
      return depth > radius * 0.6 && Math.abs(down * Math.cos(turn) - across * Math.sin(turn)) < 0.71;
    });
  });
  return {
    off: Math.hypot(left + x - spot.x, top + y - spot.y),
    filled: inner.filter(([column, row]) => isRed(column, row)).length / inner.length,
    dashes: around.filter((isOn, step) => isOn && !around.at(step - 1)).length,
  };
}

/** Where the skyline of Aosta must be seen: at a summit, and on a slope, where a picture moved to the side shows. */
const ridges = [147.66, 139.8].map((bearing) => ({ bearing, angle: aosta.horizon[Math.round((bearing - 35) * 10)]! / 100 }));

/** How far the drawn mountains lie from their place, at the worst of `ridges`. */
async function ridgesOff(page: Page) {
  const off: number[] = [];
  for (const ridge of ridges) {
    const { x, y } = await spotOf(page, ridge);
    off.push(Math.abs((await ridgeAt(page, x)) - y));
  }
  return Math.max(...off);
}

type Name = NonNullable<Awaited<ReturnType<typeof getFrame>>['names'][number]>;

/** What is written on one side of the line of an hour peak: its pixels, how many of them are red, and its height. */
const lettersOf = (page: Page, name: Name | undefined, side: 'left' | 'right') =>
  page.locator('canvas.names').evaluate(
    (canvas: HTMLCanvasElement, { x, top, side }) => {
      const density = canvas.width / canvas.getBoundingClientRect().width;
      // Without the line, and no wider than the shortest name.
      const box = [side === 'left' ? x - 66 : x + 6, top, 60, 60].map((value) => Math.round(value * density));
      const { data, width } = canvas.getContext('2d')!.getImageData(...(box as [number, number, number, number]));
      const rows: number[] = [];
      let red = 0;
      for (let at = 0; at < data.length; at += 4) {
        // Their halo lets more through, and so does a name that fades.
        if (data[at + 3]! < 230) continue;
        rows.push(Math.floor(at / 4 / width));
        if (data[at]! - data[at + 1]! > 100) red++;
      }
      return { drawn: rows.length, red, high: rows.length && (rows.at(-1)! - rows[0]! + 1) / density };
    },
    { ...name!, side },
  );

/** The strongest pixel of the names, from 0 to 255, in a box of the page. */
const inkIn = (page: Page, ...box: [x: number, y: number, width: number, height: number]) =>
  page.locator('canvas.names').evaluate((canvas: HTMLCanvasElement, box) => {
    const density = canvas.width / canvas.getBoundingClientRect().width;
    const [x, y, width, height] = box.map((value) => Math.round(value * density)) as [number, number, number, number];
    const { data } = canvas.getContext('2d')!.getImageData(x, y, width, height);
    return data.reduce((most, value, at) => (at % 4 === 3 ? Math.max(most, value) : most), 0);
  }, box);

/** Turns the view until a peak stands at a column of it. */
async function turnTo(page: Page, { bearing }: Peak, x: number) {
  const { pixelsPerDegree, width } = await getFrame(page);
  const facing = bearing - (x - width / 2) / pixelsPerDegree;
  await setState(page, { facing });
  await expectCentre(page, facing);
}

/** How far down the page the drawn mountains begin at a column of it. */
const ridgeAt = (page: Page, x: number) =>
  page.locator('canvas.mountains').evaluate((canvas: HTMLCanvasElement, x) => {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const column = Math.floor(((x - left) / width) * canvas.width);
    const { data } = canvas.getContext('2d')!.getImageData(column, 0, 1, canvas.height);
    const row = Array.from({ length: canvas.height }, (_, row) => data[row * 4 + 3]!).findIndex((alpha) => alpha > 127);
    return row < 0 ? Infinity : top + (row / canvas.height) * height;
  }, x);

declare global {
  /** How often the mountains were drawn since the test began to count. */
  var drawings: number;
}

/** Counts from now on how often the view draws. */
const countDrawings = (page: Page) =>
  page.evaluate(() => {
    window.drawings = 0;
    const { drawImage } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.drawImage = function (...given: unknown[]) {
      window.drawings++;
      Reflect.apply(drawImage, this, given);
    };
  });

/** The drawings so far, once the browser has had time for some more. */
const drawingsAfterAWhile = (page: Page) =>
  page.evaluate(async () => {
    for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
    return window.drawings;
  });

test('the sun is drawn in its place over the mountains, as a ring behind them, and the view turns by key, mouse and button', async ({ page }) => {
  const summer = atSunTime('2026-06-01', 11);
  const sun = sunAt(summer, aosta);
  await openParts(page, ['View'], { state: { moment: summer } });

  // The view follows the sun, which stands high over Becca di Nona.
  await expectCentre(page, sun.bearing);
  const disc = await redMark(page, await spotOf(page, sun));
  expect(disc.off).toBeLessThan(2);
  expect(disc.filled).toBe(1);
  expect(ridges[0]!.angle).toBeCloseTo(21.17, 1);
  expect(await ridgesOff(page)).toBeLessThan(2);

  // Only the name of the peak under the sun is red.
  const { names } = await getFrame(page);
  const [cold, warm] = [await lettersOf(page, names[0], 'left'), await lettersOf(page, names[1], 'right')];
  expect(cold.drawn).toBeGreaterThan(100);
  expect(cold.red).toBe(0);
  expect(warm.red).toBeGreaterThan(100);

  const back = page.getByRole('button', { name: backToSun });
  await expect(back).toBeHidden();
  await page.getByLabel(label).press('ArrowRight');
  await expect(async () => expect((await getFrame(page)).centre).toBeGreaterThan(sun.bearing + 1)).toPass({ timeout: 5000 });
  const turned = await redMark(page, await spotOf(page, sun));
  expect(turned.off).toBeLessThan(2);
  expect(turned.filled).toBe(1);
  expect(await ridgesOff(page)).toBeLessThan(2);

  await back.click();
  await expectCentre(page, sun.bearing);
  expect((await getState(page)).facing).toBeUndefined();
  await expect(back).toBeHidden();
  await expect(page.getByLabel(label)).toBeFocused();

  // The mountains follow the mouse, also from a peak, and the day plays on.
  const [emilius, nona] = aosta.hourPeaks;
  await setState(page, { playing: true });
  const held = await spotOf(page, nona!);
  await page.mouse.move(held.x, held.y);
  await page.mouse.down();
  await page.mouse.move(held.x + 50, held.y);
  await page.mouse.move(held.x + 120, held.y);
  await page.mouse.up();
  const { pixelsPerDegree } = await getFrame(page);
  await expectCentre(page, sun.bearing - 120 / pixelsPerDegree);
  const dragged = await getState(page);
  expect(dragged).toMatchObject({ moment: summer, playing: true });
  expect(dragged.note).toBeUndefined();

  // A press that moves up does not turn it, and one beside a peak or above its name chooses nothing.
  const summit = await spotOf(page, nona!);
  await page.mouse.move(summit.x, summit.y);
  await page.mouse.down();
  await page.mouse.move(summit.x + 4, summit.y - 20);
  // It ends on the name.
  await page.mouse.move(summit.x + 4, summit.y - 60);
  await page.mouse.up();
  await page.mouse.click(summit.x + 250, summit.y);
  await page.mouse.click(summit.x + 30, (await getFrame(page)).names[1]!.top - 40);
  expect(await getState(page)).toEqual(dragged);

  // A press on the name of one hour peak and on the summit of the other.
  const name = (await getFrame(page)).names[0]!;
  await page.mouse.click(name.x - 30, name.top + 12);
  await expectCentre(page, emilius!.bearing);
  expect((await getState(page)).note).toEqual({ peak: 0, pauses: false });
  const other = await spotOf(page, nona!);
  await page.mouse.click(other.x, other.y);
  await expectCentre(page, nona!.bearing);
  expect((await getState(page)).note).toEqual({ peak: 1, pauses: false });

  // The buttons at the sides turn it too, up to the ends of the picture.
  const [toEast, toWest] = [east, west].map((name) => page.getByRole('button', { name })) as [Locator, Locator];
  await setState(page, { facing: 35 });
  await expect(toEast).toBeDisabled();
  const first = (await getFrame(page)).centre;
  await toWest.click();
  await expectCentre(page, first + 15);
  await expect(toEast).toBeEnabled();
  await setState(page, { facing: 325 });
  await expect(toWest).toBeDisabled();
  const last = (await getFrame(page)).centre;
  await toEast.click();
  await expectCentre(page, last - 15);
  await expect(toWest).toBeEnabled();
  // At the end, the button that the visitor pressed keeps the focus and does nothing more.
  await toWest.press('Enter');
  await expectCentre(page, last);
  await expect(toWest).toBeDisabled();
  await page.keyboard.press('Enter');
  await expectCentre(page, last);
  await expect(toWest).toBeFocused();

  // Nothing is drawn for a change that it does not show, nor without one.
  await countDrawings(page);
  await setState(page, { note: undefined, playing: true });
  expect(await drawingsAfterAWhile(page)).toBe(0);
  await setState(page, { facing: undefined });
  expect(await drawingsAfterAWhile(page)).toBeGreaterThan(0);

  // In February it passes low over Becca di Nona, where the name stands: both lines of the name rise above the disc.
  const february = readDay('2026-02-15', aosta).passages[1]!;
  await setState(page, { moment: february.moment });
  const low = { bearing: nona!.bearing, angle: february.angle };
  await expectCentre(page, low.bearing);
  const over = await spotOf(page, low);
  const risen = (await getFrame(page)).names[1]!;
  expect(risen.top).toBeLessThan(over.y - 12 - 2 * 14);
  expect((await lettersOf(page, risen, 'right')).drawn).toBeGreaterThan(100);
  // Beside the line through its middle, the disc is free of letters.
  expect(await inkIn(page, over.x + 3, over.y - 12, 9, 24)).toBe(0);

  // At 9:42 on the shortest day it is still behind the same mountain.
  const winter = atSunTime('2026-12-21', 9.7);
  const hidden = sunAt(winter, aosta);
  await setState(page, { moment: winter });
  await expect(async () => {
    const ring = await redMark(page, await spotOf(page, hidden));
    expect(ring.off).toBeLessThan(2);
    expect(ring.filled).toBe(0);
    expect(ring.dashes).toBeGreaterThanOrEqual(4);
  }).toPass({ timeout: 5000 });

  // On a phone, with the sun far from both hour peaks.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(async () => expect((await getFrame(page)).width).toBe(390)).toPass({ timeout: 5000 });
  await setState(page, { moment: atSunTime('2026-06-01', 16), facing: 150 });
  await expectCentre(page, 150);

  /** What is seen of both names, and of the line of each, with a peak at a column. */
  const seenWith = async (peak: Peak, x: number) => {
    await turnTo(page, peak, x);
    const { names } = await getFrame(page);
    // Also without its name, a peak stays in the frame.
    expect(names).toEqual([expect.anything(), expect.anything()]);
    const lines: number[] = [];
    for (const hourPeak of aosta.hourPeaks) {
      const spot = await spotOf(page, hourPeak);
      lines.push(await inkIn(page, spot.x - 1, spot.y - 20, 3, 1));
    }
    return { names, lines, left: await lettersOf(page, names[0], 'left'), right: await lettersOf(page, names[1], 'right') };
  };
  /** As many pixels as in the middle, but for the rounding of the edges. */
  const expectAlike = (seen: { drawn: number }, middle: { drawn: number }) => {
    expect(middle.drawn).toBeGreaterThan(100);
    expect(Math.abs(seen.drawn / middle.drawn - 1)).toBeLessThan(0.05);
  };

  // Two names stay on their sides: whole until the edge cuts one, which then fades, but for its line.
  for (const [peak, outer, inner, toColumn] of [
    [emilius!, 'left', 'right', (way: number) => way],
    [nona!, 'right', 'left', (way: number) => 390 - way],
  ] as const) {
    const middle = await seenWith(peak, 195);
    expectAlike((await seenWith(peak, toColumn(112)))[outer], middle[outer]);
    const cut = await seenWith(peak, toColumn(70));
    expect(cut[outer].drawn).toBe(0);
    expectAlike(cut[inner], middle[inner]);
    expect(Math.min(...middle.lines)).toBeGreaterThan(150);
    expect(Math.min(...cut.lines)).toBeGreaterThan(150);
    expect(cut.names[peak === emilius ? 0 : 1]!.x).toBeCloseTo(toColumn(70), 0);
  }

  // Where the name is gone, a press finds only the summit.
  const { names: [gone] } = await seenWith(emilius!, 70);
  const before = await getState(page);
  await page.mouse.click(gone!.x - 30, gone!.top + 12);
  expect(await getState(page)).toEqual(before);
  const left = await spotOf(page, emilius!);
  await page.mouse.click(left.x, left.y);
  await expect(async () => expect((await getState(page)).note).toEqual({ peak: 0, pauses: false })).toPass({ timeout: 5000 });

  // A single name goes to the other side of its line before the edge cuts it.
  const [grivola] = read('saint-pierre').hourPeaks;
  await setState(page, { place: 'saint-pierre', moment: atSunTime('2026-06-01', 16), facing: grivola!.bearing });
  await expectCentre(page, grivola!.bearing);
  const single = async (x: number) => {
    await turnTo(page, grivola!, x);
    const { names: [name] } = await getFrame(page);
    const [toLeft, toRight] = [await lettersOf(page, name, 'left'), await lettersOf(page, name, 'right')];
    const edges = Math.max(await inkIn(page, 0, name!.top, 1, 50), await inkIn(page, 389, name!.top, 1, 50));
    return { left: toLeft.drawn > 100, right: toRight.drawn > 100, edges };
  };
  expect(await single(195)).toEqual({ left: false, right: true, edges: 0 });
  expect(await single(70)).toEqual({ left: false, right: true, edges: 0 });
  expect(await single(375)).toEqual({ left: true, right: false, edges: 0 });
  for (let x = 205; x < 375; x += 10) {
    const { left, right, edges } = await single(x);
    expect([left !== right, edges], `at ${x}`).toEqual([true, 0]);
  }

  // The names grow with the letters of the page.
  await turnTo(page, grivola!, 195);
  const usual = await lettersOf(page, (await getFrame(page)).names[0], 'right');
  await page.addStyleTag({ content: 'html { font-size: 24px }' });
  await expect(async () => {
    const large = await lettersOf(page, (await getFrame(page)).names[0], 'right');
    expect(large.high).toBeGreaterThan(usual.high * 1.25);
  }).toPass({ timeout: 5000 });
});
