import { test, type Page } from '@playwright/test';
import type { Camera } from '../../src/map/camera';
import type { listenToKeys } from '../../src/map/input';
import type { createLabels } from '../../src/map/labels';
import type { placeNames, Places, ShownName, sightOf } from '../../src/map/points';
import type { loadValley, showValley } from '../../src/map/start';
import { metre } from '../../src/map/view';
import { tabKey } from './keyboard';
import { expect, patience } from './map';
import { matrixOf, openForMap, settle, spotsOf, type KeptWindow } from './map-alone';

test.describe.configure({ timeout: 4 * patience });
// The camera then takes its new place at once.
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

/** What this test keeps in the page; `named` is what writing the last frame returned. */
type Stage = typeof window & {
  show(shown: ShownName[]): void;
  camera: Camera;
  named: Places;
  idAt: ReturnType<typeof createLabels>['idAt'];
};

const place = (name: string, x: number, y: number): ShownName => ({ id: name, name, x, y, approximate: false, colour: '#1d1d1f' });
/** Far enough apart that all are written; those that come first here are not the western ones. */
const places = [
  place('Aosta', 456.1, 310.8),
  place('Pont-Saint-Martin', 874, 491.5),
  place('Courmayeur', 151.1, 236.8),
  place('Saint-Vincent', 744.7, 299.8),
  place('Cogne', 485.7, 475.1),
  place('Gressoney-Saint-Jean', 902.5, 268.4),
  place('La Thuile', 128.7, 325.9),
  place('Valtournenche', 726.2, 141.4),
  place('Arvier', 318.8, 352),
  place('Champorcher', 718.9, 458.7),
];
const westToEast = [...places].sort((a, b) => a.x - b.x).map(({ name }) => name);

/** Starts a still map on which the names are buttons, as a page would. */
async function openNames(page: Page, shown: ShownName[]) {
  await openForMap(page);
  await page.evaluate(
    async ([shown, start, labelsModule, points]) => {
      const { kept } = window as unknown as KeptWindow;
      const valleys = (await import(start!)) as { loadValley: typeof loadValley; showValley: typeof showValley };
      const { createLabels: create } = (await import(labelsModule!)) as { createLabels: typeof createLabels };
      const names = (await import(points!)) as { placeNames: typeof placeNames; sightOf: typeof sightOf };
      const canvas = document.querySelector('canvas')!;
      const layer = document.querySelector<HTMLElement>('.map-labels')!;
      canvas.tabIndex = 0;

      let drawn: () => void;
      let failed: (error: Error) => void;
      const isDrawn = new Promise<void>((resolve, reject) => ([drawn, failed] = [resolve, reject]));
      const report = (state?: string) => {
        if (state === 'drawn') drawn();
        else if (state) failed(new Error(`The map is ${state}.`));
      };
      const valley = (await valleys.loadValley(canvas, report, { heights: '/data/heights.bin', stepOnPhones: 1 }))!;
      const { surface } = valley;
      let standing = names.placeNames(shown as ShownName[], undefined, surface);
      let changed = () => {};
      const labels = create(layer, surface, '.glass', () => changed(), (id) => kept.chosen.push(id));
      const map = valleys.showValley(valley, {
        surface,
        build: (_, drawTerrain) => (view, lens, width, height) => {
          const sight = names.sightOf(view, lens, width, height, standing.length);
          drawTerrain(sight.matrix, view.distance, false);
          (window as unknown as Stage).named = labels.write(standing, sight);
        },
        choose: () => {},
      });
      changed = map.changed;
      const show = (next: ShownName[]) => {
        standing = names.placeNames(next, undefined, surface);
        changed();
      };
      Object.assign(window, { show, camera: map.camera, idAt: labels.idAt });
      await isDrawn;
    },
    [shown, '/modules/map/start', '/modules/map/labels', '/modules/map/points'] as const,
  );
  await settle(page);
}

async function show(page: Page, shown: ShownName[]) {
  await page.evaluate((shown) => (window as unknown as Stage).show(shown), shown);
  await settle(page);
}

const without = (...names: string[]) => places.filter(({ name }) => !names.includes(name));

/** Checks which names can be seen, and that writing them returned just these places. */
async function expectShown(page: Page, names: string[], what: string) {
  const shown = await page.evaluate(() => ({
    seen: [...document.querySelectorAll('.map-labels button')]
      .filter((button) => button.checkVisibility({ opacityProperty: true }))
      .map((button) => button.textContent!)
      .sort(),
    returned: (window as unknown as Stage).named.map(({ name }) => name).sort(),
  }));
  const sorted = [...names].sort();
  expect(shown, what).toEqual({ seen: sorted, returned: sorted });
}

/** What a click on the canvas would choose in the middle of the box of a name. */
const chosenAt = async (page: Page, name: string) => {
  const box = (await page.locator('.map-labels button', { hasText: name }).boundingBox())!;
  return page.evaluate(
    (at) => (window as unknown as Stage).idAt(at),
    [box.x + box.width / 2, box.y + box.height / 2] as const,
  );
};

/** Lays a part of a page over the map, with a button in it. */
const lay = (page: Page, classes: string, style: string) =>
  page.evaluate(
    ([classes, style]) =>
      document.body.insertAdjacentHTML(
        'beforeend',
        `<div class="${classes}" style="position: fixed; ${style}"><button>Chiudi</button></div>`,
      ),
    [classes, style] as const,
  );

const takeAway = (page: Page) => page.evaluate(() => document.querySelector('.glass')!.remove());

/** A place high above all ground, where no mountain hides it. */
type High = ShownName & { ownHeight: number };

const spotOfHigh = async (page: Page, places: High[]) =>
  spotsOf(page, places.map(({ x, y, ownHeight }) => ({ x, y, height: ownHeight })));

/** A place whose point stands so many pixels right of that of another one, and below it. */
async function beside(page: Page, from: High, name: string, right: number, down: number): Promise<High> {
  const tried = [from, { ...from, x: from.x + 10 }, { ...from, ownHeight: from.ownHeight + 1 }];
  const [at, east, up] = await spotOfHigh(page, tried);
  const [ux, uy, vx, vy] = [east![0] - at![0], east![1] - at![1], up![0] - at![0], up![1] - at![1]];
  const det = ux * vy - uy * vx;
  const [tens, higher] = [(right * vy - down * vx) / det, (ux * down - uy * right) / det];
  return { ...place(name, from.x + 10 * tens, from.y), ownHeight: from.ownHeight + higher };
}

/** The least way from line to line between two names that stand one above the other. */
const closestLines = (page: Page) =>
  page.locator('.map-labels button').evaluateAll((buttons) => {
    const boxes = buttons.map((button) => button.getBoundingClientRect());
    const ways = boxes.flatMap((one, at) =>
      boxes
        .slice(at + 1)
        .filter((other) => one.left < other.right && other.left < one.right)
        .map((other) => Math.abs(one.top - other.top)),
    );
    return Math.min(Infinity, ...ways);
  });

/** The name that has the focus, or what else has it. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement!;
    if (element.closest('.map-labels')) return element.textContent!;
    return element.tagName.toLowerCase();
  });

test('names are buttons from west to east, which keep the focus and give way to what lies over them', async ({ page }) => {
  const [tab, back] = [tabKey(page), tabKey(page, true)];
  const map = page.locator('canvas');
  const buttons = page.locator('.map-labels button');
  const button = (name: string) => buttons.filter({ hasText: name });
  /** Who has the focus after each of so many presses of a key. */
  const tour = async (key: string, presses: number) => {
    const went: string[] = [];
    for (let press = 0; press < presses; press++) {
      await page.keyboard.press(key);
      went.push(await focused(page));
    }
    return went;
  };

  // The others come later, between those that are there.
  await openNames(page, places.filter((_, at) => at % 2));
  await expect(buttons).toHaveCount(places.length / 2);
  await show(page, places);
  await expect(buttons).toHaveCount(places.length);
  await expectShown(page, westToEast, 'all are written');

  await map.focus();
  expect(await tour(tab, places.length), 'Tab').toEqual(westToEast);
  expect(await tour(back, places.length), 'Shift+Tab').toEqual([...westToEast.slice(0, -1).reverse(), 'canvas']);

  // A page passes the keys of a name on to the map.
  await page.evaluate(async (module) => {
    const input = (await import(module)) as { listenToKeys: typeof listenToKeys };
    input.listenToKeys(document.querySelector<HTMLElement>('.map-labels')!, (window as unknown as Stage).camera);
  }, '/modules/map/input');
  await button('Aosta').focus();
  const before = await matrixOf(page);
  await page.keyboard.press('ArrowRight');
  await settle(page);
  expect(await matrixOf(page), 'an arrow key moves the map').not.toEqual(before);
  expect(await focused(page)).toBe('Aosta');
  await page.keyboard.press('ArrowLeft');
  await settle(page);
  await expect(buttons).toHaveCount(places.length);

  // A screen reader presses a name while the focus is elsewhere.
  await map.focus();
  await button('Arvier').evaluate((name: HTMLElement) => name.click());
  expect(await focused(page), 'the pressed name takes the focus').toBe('Arvier');
  await button('Cogne').focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as unknown as KeptWindow).kept.chosen)).toEqual(['Arvier', 'Cogne']);

  // A note that opens over the whole map: of the names only the one that opened it stays, unseen, besides one with the
  // focus. When that one goes, the focus does not land on the unseen name, though it is the next one to the east.
  await button('Aosta').focus();
  await lay(page, 'card glass', 'inset: 0');
  await show(page, places);
  await expectShown(page, ['Aosta'], 'the name with the focus, under the note');
  await show(page, without('Aosta'));
  expect(await focused(page), 'not on the unseen name').toBe('canvas');
  await page.getByRole('button', { name: 'Chiudi' }).focus();
  await show(page, places);
  await expect(buttons).toHaveText(['Cogne']);
  await expectShown(page, [], 'under the note');
  expect(await chosenAt(page, 'Cogne'), 'a click does not choose an unseen name').toBeUndefined();
  await map.focus();
  expect(await tour(tab, 1), 'Tab passes the unseen name by').toEqual(['button']);
  // The note gives the focus back and closes.
  await button('Cogne').focus();
  expect(await focused(page)).toBe('Cogne');
  await takeAway(page);
  await show(page, places);
  await expectShown(page, westToEast, 'the note is closed');
  expect(await focused(page)).toBe('Cogne');
  expect([...(await tour(back, 1)), ...(await tour(tab, 1))], 'Tab reaches the name again').toEqual(['Aosta', 'Cogne']);
  expect(await chosenAt(page, 'Cogne')).toBe('Cogne');
  // A name with the focus does not go for lack of room.
  await lay(page, 'glass', 'inset: 0');
  await show(page, places);
  await expectShown(page, ['Cogne'], 'the name with the focus, under a panel');
  expect(await focused(page)).toBe('Cogne');
  // It stays inside a window that becomes smaller.
  await page.setViewportSize({ width: 720, height: 450 });
  await settle(page);
  const small = (await button('Cogne').boundingBox())!;
  expect(small.x + small.width, 'inside the window, to the right').toBeLessThanOrEqual(720);
  expect(small.y + small.height, 'inside the window, at the bottom').toBeLessThanOrEqual(450);
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle(page);
  await takeAway(page);
  // Once the focus has moved on, that name goes under a panel like any other.
  await map.focus();
  await lay(page, 'glass', 'inset: 0');
  await show(page, places);
  await expect(buttons).toHaveCount(0);
  await takeAway(page);
  await show(page, places);
  await expect(buttons).toHaveCount(places.length);

  // As clouds that rise take names away, also two neighbours at once.
  await button('Aosta').focus();
  await show(page, without('Aosta'));
  expect(await focused(page), 'the next one to the east').toBe('Cogne');
  await show(page, without('Aosta', 'Cogne', 'Champorcher'));
  expect(await focused(page), 'the next one that stays').toBe('Valtournenche');
  await button('Gressoney-Saint-Jean').focus();
  await show(page, without('Aosta', 'Cogne', 'Champorcher', 'Gressoney-Saint-Jean'));
  expect(await focused(page), 'none to the east').toBe('Pont-Saint-Martin');
  await show(page, []);
  await expect(buttons).toHaveCount(0);
  expect(await focused(page), 'no name left').toBe('canvas');

  const aosta: High = { ...place('Aosta', 456.1, 310.8), ownHeight: 5000 * metre };
  await show(page, [aosta]);
  await expectShown(page, ['Aosta'], 'high above the ground');
  const [[x, y]] = (await spotOfHigh(page, [aosta])) as [[number, number]];
  const box = (await button('Aosta').boundingBox())!;
  const end = box.x + box.width - x;

  // Both of these would have room for their name to the right of their point.
  await show(page, [aosta, await beside(page, aosta, 'Nus', end - 2, 0)]);
  await expectShown(page, ['Aosta'], 'a point under another name');
  await show(page, [aosta, await beside(page, aosta, 'Nus', end + 10, 0)]);
  await expectShown(page, ['Aosta', 'Nus'], 'a point beside that name');
  await lay(page, 'glass', `left: ${x - 40}px; top: ${y - 20}px; width: 41px; height: 40px`);
  await show(page, [aosta]);
  await expectShown(page, [], 'a point under a panel');
  await takeAway(page);
  await lay(page, 'glass', `left: ${x - 46}px; top: ${y - 20}px; width: 40px; height: 40px`);
  await show(page, [aosta]);
  await expectShown(page, ['Aosta'], 'a point beside a panel');
  await takeAway(page);

  // A finger needs 24 pixels from line to line.
  await show(page, [aosta, await beside(page, aosta, 'Nus', -2, 22)]);
  await expectShown(page, ['Aosta', 'Nus'], 'one point 22 pixels below the other');
  expect(await closestLines(page)).toBeGreaterThanOrEqual(24);
});
