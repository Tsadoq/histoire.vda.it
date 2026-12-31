import { test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import type { End } from '../../src/flight/arrival';
import { expect, patience } from '../component/map';

test.describe.configure({ timeout: 4 * patience });
test.use({ actionTimeout: patience, navigationTimeout: patience });

const home = '/it/';
const path = '/it/heure-sur-les-montagnes/';

/** How far the last picture of a flight is from the mountains of the page. */
interface Miss {
  /** Between the two outlines, in pixels. */
  mean: number;
  worst: number;
  /** Between the colours over the same sky, from 0 to 255, on average. */
  colour: number;
}

/** What the page of the hours keeps of the way to it. Times are in milliseconds, as `performance.now()` gives them. */
interface Way {
  /** When the page came on the screen. */
  appeared: number;
  /** When its program had first drawn the view and the controls. */
  drawn?: number;
  /** When it first showed whole, with nothing of the way over it. */
  whole?: number;
  /** Whether the start picture has been on the screen. */
  hasShownStart: boolean;
  /** The browser has changed the home page into this one. */
  hasChange: boolean;
  /** How the page was when the first tap, key or click came. */
  tap?: { time: number; isFlying: boolean; isWhole: boolean };
  /** When the flight could not draw its second picture, after `breaks-flight`. */
  broke?: number;
  isLimitLifted: boolean;
  /** The first picture of the flight: what still moved in the change of page, and how far it is from the start picture. */
  begun?: { changes: number; jump: number };
  /** Why the way was over. */
  end?: End;
  /** When the page got another width. */
  turned?: number;
  /** The light of the flight has come. */
  hasLight: boolean;
  /** The light, which is large, still takes up memory. */
  keepsLight: () => boolean;
  /** After a landing: compares its last picture with the page as it is now. */
  miss?: () => Miss;
}

declare global {
  interface Window {
    way: Way;
  }
}

/**
 * What the page of the hours does from then on, once a test has `set` it: no limit of 2.5 seconds, which a flight without
 * a graphics card needs, though one that has begun still ends when the page has not stopped its clock; a change of page
 * that takes ten times as long; an error at the second picture of a flight; a click while a flight prepares its first
 * one; no drawing context, as with a blocked graphics card.
 */
type Setting = 'lifts-limit' | 'slows-change' | 'breaks-flight' | 'clicks-early' | 'has-no-context';

/** Has the page of the hours keep `window.way`. */
const watchWay = (page: Page) =>
  page.addInitScript((path) => {
    if (location.pathname !== path) return;
    const way: Way = {
      ...{ appeared: 0, hasShownStart: false, hasChange: false, isLimitLifted: false, hasLight: false },
      keepsLight: () => false,
    };
    window.way = way;
    const hasClass = (name: string) => document.documentElement.classList.contains(name);

    const isSet = (what: Setting) => !!sessionStorage.getItem(what);

    if (isSet('lifts-limit')) {
      const wait = window.setTimeout;
      window.setTimeout = ((task: () => void, delay?: number) => {
        if (delay !== 2500) return wait(task, delay);
        way.isLimitLifted = true;
        return setInterval(() => hasClass('aloft') && task(), delay);
      }) as typeof setTimeout;
    }

    /** What moves while one page changes into the other. */
    const changes = () =>
      document.getAnimations().filter(({ effect, playState }) => {
        // WebKit can keep one that has ended.
        return playState === 'running' && (effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition');
      });
    const opacityOf = (part: Element) => Number(getComputedStyle(part).opacity);
    const isShown = (part: Element) => part.checkVisibility({ visibilityProperty: true }) && opacityOf(part) > 0;
    const isWhole = () => {
      const start = document.querySelector('#start');
      if (start && isShown(start)) way.hasShownStart = true;
      if (!document.querySelector('.view .turn') || !document.querySelector('.panel .play')) return false;
      way.drawn ??= performance.now();
      const parts = [...document.querySelectorAll('.hours .scene > :not(astro-slot), .hours .view > *')];
      const covers = [...document.querySelectorAll('#start, canvas.flight')];
      return parts.every((part) => opacityOf(part) === 1) && !covers.some(isShown) && !changes().length;
    };
    requestAnimationFrame(function look(now) {
      way.appeared ||= now;
      if (isWhole()) way.whole = performance.now();
      else requestAnimationFrame(look);
    });

    const create = window.createImageBitmap;
    window.createImageBitmap = async (source: ImageBitmapSource, ...rest: []) => {
      const bitmap = await create(source, ...rest);
      // Only the light comes from a file, not from a picture of the page. A closed one has no size.
      if (source instanceof Blob) Object.assign(way, { hasLight: true, keepsLight: () => bitmap.width > 0 });
      return bitmap;
    };

    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (kind === 'webgl2' && isSet('has-no-context')) return null;
      // The first thing that the flight does. The click comes once it listens for the end, long before its first picture.
      if (kind === 'webgl2' && isSet('clicks-early') && !way.tap) {
        queueMicrotask(() => document.querySelector<HTMLElement>('.surface')!.click());
      }
      return getContext.call(this, kind as '2d', ...(rest as []));
    } as typeof getContext;

    const slowChange = () => {
      for (const change of changes()) change.playbackRate = 0.1;
    };
    addEventListener('pagereveal', ({ viewTransition }) => {
      way.hasChange = !!viewTransition;
      // Fails when something ends the change early.
      if (isSet('slows-change')) viewTransition?.ready.then(slowChange).catch(() => {});
    });

    // Set before the page listens itself, so it tells how things were until the tap.
    const noteTap = () => {
      way.tap ??= {
        time: performance.now(),
        isFlying: hasClass('flying') && window.arrival?.isOver === false,
        isWhole: way.whole !== undefined,
      };
      // Left alone, the change would be over 300 ms after the first tap in any case.
      slowChange();
    };
    for (const press of ['pointerdown', 'keydown', 'click']) addEventListener(press, noteTap, true);

    if (isSet('breaks-flight')) {
      const cards = WebGL2RenderingContext.prototype;
      const { drawElements } = cards;
      cards.drawElements = function (...asked) {
        // The class comes with the first picture.
        if (!hasClass('aloft')) return drawElements.apply(this, asked);
        way.broke ??= performance.now();
        throw new Error('The test breaks the flight.');
      };
    }

    /** The picture of a canvas in the size that it has on the screen. */
    const read = (canvas: HTMLCanvasElement) => {
      const { width, height } = canvas.getBoundingClientRect();
      const pen = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
      pen.drawImage(canvas, 0, 0, width, height);
      return pen.getImageData(0, 0, width, height);
    };
    /** For each column, how far down the mountains begin: where they cover half of what is behind them. */
    const outlineOf = ({ data, width, height }: ImageData) =>
      Array.from({ length: width }, (_, column) => {
        const cover = (row: number) => data[(row * width + column) * 4 + 3]! / 255;
        let row = 0;
        while (row < height && cover(row) <= 0.5) row++;
        return row > 0 && row < height ? row - (cover(row) - 0.5) / (cover(row) - cover(row - 1)) : NaN;
      });
    /** The mean difference of two pictures where they lie on the page, over its grey, from 0 to 255. */
    const differenceOf = (...pictures: [HTMLImageElement, HTMLCanvasElement]) => {
      const [one, other] = pictures.map((picture) => {
        const { x, y, width, height } = picture.getBoundingClientRect();
        const pen = new OffscreenCanvas(innerWidth, innerHeight).getContext('2d')!;
        pen.fillStyle = '#f5f5f7';
        pen.fillRect(0, 0, innerWidth, innerHeight);
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(picture, x, y, width, height);
        return pen.getImageData(0, 0, innerWidth, innerHeight).data;
      });
      return one!.reduce((sum, value, at) => sum + Math.abs(value - other![at]!), 0) / one!.length;
    };
    const across = innerWidth;
    addEventListener('resize', () => {
      if (innerWidth !== across) way.turned ??= performance.now();
    });
    document.addEventListener('DOMContentLoaded', () => {
      const { arrival } = window;
      if (!arrival) return;
      const { begin, end } = arrival;
      arrival.begin = () => {
        begin();
        const [start, canvas] = [document.querySelector<HTMLImageElement>('#start img')!, document.querySelector<HTMLCanvasElement>('canvas.flight')!];
        way.begun ??= { changes: changes().length, jump: differenceOf(start, canvas) };
      };
      arrival.end = (how) => {
        way.end ??= how;
        end(how);
      };
      arrival.onEnd(() => {
        if (!hasClass('landing') || !hasClass('aloft')) return;
        // Only now: a moment later the canvas gives its picture no more.
        const landed = read(document.querySelector('canvas.flight')!);
        way.miss = () => {
          const mountains = read(document.querySelector('.view .mountains')!);
          const rows = outlineOf(mountains);
          const off = outlineOf(landed).map((row, column) => Math.abs(row - rows[column]!));
          const sky = [140, 180, 230];
          let [sum, count] = [0, 0];
          for (let at = 0; at < mountains.data.length; at += 4) {
            if (!mountains.data[at + 3]) continue;
            count += 3;
            sky.forEach((behind, channel) => {
              const over = ({ data }: ImageData) => behind + ((data[at + channel]! - behind) * data[at + 3]!) / 255;
              sum += Math.abs(over(landed) - over(mountains));
            });
          }
          return { mean: off.reduce((sum, row) => sum + row) / off.length, worst: Math.max(...off), colour: sum / count };
        };
      });
    });
  }, path);

/** From the home page to the hours, as a visitor goes. */
async function follow(page: Page) {
  await page.locator('.scene.time').getByRole('link', { name: it.home.pages.time.button, exact: true }).click();
  await page.waitForURL(`**${path}`);
}

/** Waits until the page has shown whole. */
async function wayTo(page: Page, when = 'at its address') {
  await expect.poll(() => page.evaluate(() => window.way?.whole), `the whole page ${when}`).toBeTruthy();
  return page.evaluate(() => window.way);
}

const set = (page: Page, what: Setting) => page.evaluate((what) => sessionStorage.setItem(what, 'yes'), what);

/** Has the browser leave this page without changing it into the next one, as some browsers always do. */
const leaveWithoutChange = (page: Page) => page.addStyleTag({ content: '@view-transition { navigation: none }' });

/** What the controls say that a tap could reach. */
const controlsOf = (page: Page) =>
  page.evaluate(() => ({
    play: document.querySelector('.play')!.textContent,
    time: document.querySelector<HTMLInputElement>('.slider input')!.value,
    note: document.querySelector('.note')!.textContent,
    facesSun: !document.querySelector('.back-to-sun'),
  }));

test.describe(() => {
  test.use({ hasTouch: true });

  test('a tap ends the flight at once and presses nothing, without one it lands on the page, and an error leaves nothing over it', { tag: '@phone' }, async ({ page }) => {
    await watchWay(page);
    // The page by its address, for the places of its controls. Chromium also often leaves out a change to a page that it
    // has never loaded.
    await page.goto(path);
    await wayTo(page);
    const asOpened = await controlsOf(page);
    const middleOf = async (selector: string, share = 0.5) => {
      const { x, y, width, height } = (await page.locator(selector).boundingBox())!;
      return [x + width * share, y + height / 2] as const;
    };
    /** On the summit in the middle, at the lower end of the line from the sun. */
    const summit = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('.view .names')!;
      const { data } = canvas.getContext('2d')!.getImageData(canvas.width / 2, 0, 1, canvas.height);
      const row = data.findLastIndex((value, at) => at % 4 === 3 && value > 0) / 4;
      return [innerWidth / 2, (row / canvas.height) * canvas.clientHeight] as const;
    });
    const back = async () => {
      await page.goBack();
      await page.waitForURL(`**${home}`);
    };
    /** Goes from home until the flight is over the ground, which without a graphics card takes some seconds. */
    const fly = async (when: string) => {
      await follow(page);
      await expect(page.locator('.aloft'), `the flight over the ground ${when}`).toBeAttached();
      const { changes, jump } = (await page.evaluate(() => window.way.begun))!;
      expect(changes, `what still moves in the change of page as the flight begins ${when}`).toBe(0);
      expect(jump, `from the start picture to the first one of the flight ${when}`).toBeLessThanOrEqual(1);
    };
    const expectEnd = async (asked: string) => {
      const { appeared, drawn, tap, whole, isLimitLifted } = await wayTo(page, asked);
      // On a busy computer a tap can come much later than asked.
      const when = `${asked}, which came after ${Math.round(tap!.time - appeared)} ms`;
      expect(isLimitLifted, 'the limit of 2.5 seconds').toBe(true);
      expect(tap, `the flight ${when}`).toMatchObject({ isFlying: true, isWhole: false });
      // On a slow computer the first tap comes before the program of the page has drawn anything.
      expect(whole! - Math.max(tap!.time, drawn!), `until the page shows whole ${when}`).toBeLessThanOrEqual(300);
      await expect(page.locator('#start, canvas.flight, .shield'), `the parts of the way go ${when}`).toHaveCount(0);
      expect(await page.evaluate(() => window.way.keepsLight()), `the light takes up memory ${when}`).toBe(false);
    };
    const expectUntouched = async (when: string) => expect(await controlsOf(page), `the controls ${when}`).toEqual(asOpened);

    const taps = [
      { after: 200, on: 'the button', at: await middleOf('.play') },
      { after: 1000, on: 'the slider', at: await middleOf('.slider input', 0.2) },
      { after: 3000, on: 'the summit', at: summit },
    ] as const;

    await page.goto(home);
    await set(page, 'lifts-limit');
    for (const { after, on, at } of taps) {
      const when = `at a tap on ${on}, ${after} ms after the page appears`;
      await (after === 3000 ? fly(when) : follow(page));
      await page.waitForFunction((after) => performance.now() - window.way.appeared >= after, after);
      await page.touchscreen.tap(...at);
      await expectEnd(when);
      await expectUntouched(when);
      // The same tap would have pressed something.
      await page.touchscreen.tap(...at);
      await expect.poll(() => controlsOf(page), `a second tap on ${on}`).not.toEqual(asOpened);
      await back();
    }

    // Here the view of the page comes last of all that the flight waits for.
    const data = '**/data/hours/aosta.json';
    await page.route(data, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    await leaveWithoutChange(page);
    await fly('without a change of page');
    await page.unroute(data);
    expect(await page.evaluate(() => window.way.hasChange)).toBe(false);
    await page.keyboard.press('ArrowRight');
    await expectEnd('at a key');
    await expectUntouched('at a key');
    await back();

    // A screen reader presses a button with a click alone. What listens for the end must not keep the page from it.
    await fly('before a click');
    await page.evaluate(() => {
      window.arrival!.onEnd(() => {
        throw new Error('The test breaks a listener.');
      });
      document.querySelector<HTMLElement>('.view .east')!.click();
    });
    await expectEnd('at a click, with a listener that throws an error');
    await back();

    // This time nobody taps, but the bars of the phone come back on the way, which makes the page lower.
    await fly('without a tap');
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width, height: height - 50 });
    await wayTo(page, 'after a landing');
    const miss = await page.evaluate(() => window.way.miss?.());
    expect(miss, 'a flight that has landed').toBeDefined();
    // As in `flight.spec.ts` of the component tests: 0.1 and 0.25 degrees, of at least 6 pixels each.
    expect(miss!.mean, 'outline, in pixels').toBeLessThanOrEqual(0.6);
    expect(miss!.worst, 'outline, in pixels').toBeLessThanOrEqual(1.5);
    expect(miss!.colour, 'colours').toBeLessThanOrEqual(2.5);
    await expectUntouched('after a landing');
    await back();

    // A phone is turned while the flight still waits for its ground.
    const ground = /\/ground\.[^/]*bin$/;
    await page.route(ground, () => {});
    await follow(page);
    await page.evaluate(() => window.arrival!.shown);
    await page.setViewportSize({ width: height, height: width });
    const way = await wayTo(page, 'on a turned phone');
    expect(way.end).toBe('resized');
    expect(way.whole! - Math.max(way.turned!, way.drawn!), 'until the page shows whole on a turned phone').toBeLessThanOrEqual(300);
    await page.unroute(ground);
    await page.setViewportSize({ width, height });
    await back();

    // No limit of time holds any more once the flight has begun.
    await set(page, 'breaks-flight');
    // Else a flight without a graphics card is ready only after the change of page, whether it waits for it or not.
    await set(page, 'slows-change');
    await fly('before it breaks');
    const { broke, whole } = await wayTo(page, 'after an error in the flight');
    expect(whole! - broke!, 'until the page shows whole after an error in the flight').toBeLessThanOrEqual(1000);
    await back();

    await set(page, 'clicks-early');
    await follow(page);
    await expectEnd('at a click while the flight prepares');
  });
});

test('the page never waits for the flight: not with reduced motion, without WebGL2 or when a file is missing or late', async ({ page }) => {
  /** What the page has loaded, without the home page before it. */
  const filesOf = () =>
    page.evaluate(() => {
      const addresses = performance.getEntriesByType('resource').map(({ name }) => name);
      return addresses.filter((address) => !address.startsWith('blob:')).map((address) => new URL(address).pathname);
    });
  /** Goes to the page from home, checks how soon it shows whole, and tells whether the start picture came first. */
  const arrive = async (when: string, limit = 3500) => {
    await page.goto(home);
    await follow(page);
    const { appeared, whole, hasShownStart } = await wayTo(page, when);
    expect(whole! - appeared, `until the page shows ${when}`).toBeLessThanOrEqual(limit);
    return hasShownStart;
  };
  /** Checks it once the parts of the way are gone; `hasCome` when the light has surely loaded. */
  const expectNoLight = async (when: string, hasCome = false) => {
    await expect(page.locator('.shield')).toHaveCount(0);
    const { hasLight, keepsLight } = await page.evaluate(() => ({ ...window.way, keepsLight: window.way.keepsLight() }));
    if (hasCome) expect(hasLight, `the light has come ${when}`).toBe(true);
    expect(keepsLight, `the light takes up memory ${when}`).toBe(false);
  };

  await watchWay(page);
  await page.goto(path);
  await wayTo(page);
  await page.waitForLoadState('networkidle');
  const atAddress = await filesOf();
  const [ground, light, program] = [/\/ground\.[^/]*bin$/, /\/light\.[^/]*avif$/, /\/join\.[^/]*js$/];
  for (const file of [ground, light, program]) expect(atAddress).not.toContainEqual(expect.stringMatching(file));
  const expectNoMore = async (when: string) => {
    expect(await arrive(when), `a start picture ${when}`).toBe(false);
    await page.waitForLoadState('networkidle');
    const more = (await filesOf()).filter((file) => !atAddress.includes(file));
    // Chromium takes the start picture, which stays hidden, from the memory of the home page.
    expect(more.filter((file) => !file.includes('/evening-')), `files ${when}`).toEqual([]);
  };

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expectNoMore('with reduced motion');

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const arriveWithout = async (name: string, file: RegExp) => {
    let isAsked = false;
    await page.route(file, (route) => {
      isAsked = true;
      return route.fulfill({ status: 404 });
    });
    // Long before the limit of 2.5 seconds.
    await arrive(`with a missing ${name}`, 2000);
    expect(isAsked, `the page has asked for the missing ${name}`).toBe(true);
    await expectNoLight(`with a missing ${name}`);
    await page.unroute(file);
  };
  // Before any visit that loads it: WebKit then takes the program from its memory, and never asks for it.
  await arriveWithout('program', program);

  let [isGroundAsked, isStopped] = [false, false];
  page.on('requestfailed', (request) => void (isStopped ||= ground.test(request.url())));
  await page.route(ground, () => void (isGroundAsked = true));
  expect(await arrive('with a ground that does not come'), 'a start picture').toBe(true);
  // So the checks above, that no other visit loads these files, can fail.
  expect(isGroundAsked, 'the flight has asked for its ground').toBe(true);
  for (const file of [light, program]) expect(await filesOf()).toContainEqual(expect.stringMatching(file));
  await expectNoLight('with a ground that does not come', true);
  expect(isStopped, 'the download of the ground stops').toBe(true);
  await page.unroute(ground);

  await arriveWithout('ground', ground);
  await arriveWithout('light', light);

  // Escape ends the way, and only a second one closes the note that has been under it.
  await page.route(ground, () => {});
  await page.goto(home);
  await set(page, 'lifts-limit');
  await follow(page);
  const note = page.locator('.note section');
  await expect(note).toBeAttached();
  await page.keyboard.press('Escape');
  const { tap, whole, drawn } = await wayTo(page, 'at Escape');
  expect(tap, 'the way at Escape').toMatchObject({ isFlying: true, isWhole: false });
  expect(whole! - Math.max(tap!.time, drawn!), 'until the page shows whole at Escape').toBeLessThanOrEqual(300);
  await expect(note, 'the note after Escape').toBeVisible();
  await page.keyboard.press('Escape');
  await expect(note, 'the note after a second Escape').toHaveCount(0);
  await page.unroute(ground);

  await page.goto(home);
  await set(page, 'has-no-context');
  await arrive('without a drawing context');
  await expectNoLight('without a drawing context', true);

  await page.addInitScript(() => {
    delete (window as Partial<typeof globalThis>).WebGL2RenderingContext;
  });
  await expectNoMore('without WebGL2');
});
