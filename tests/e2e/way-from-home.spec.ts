import { test, type Page } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { withoutMap } from '../component/filter-forms';
import { expect, patience } from '../component/map';

test.describe.configure({ timeout: 4 * patience });
test.use({ actionTimeout: patience, navigationTimeout: patience });

const texts = { it, fr };

interface Box {
  left: number;
  top: number;
  width: number;
}

/** The start picture and the picture that leaves, at one moment of the change of page. */
interface Moment extends Box {
  /** Opacity of the valley that leaves and of the one that comes. */
  old: number;
  new: number;
  /** How the two add up. */
  blending: string[];
}

declare global {
  interface Window {
    /** Whether the start picture has been on the screen since the page began to load. */
    hasShownStart: boolean;
    /** What the change of page looked like; `undefined` until it has run, `null` when the browser made none. */
    change?: {
      /** By which the browser finds the same valley on both pages. */
      name: string;
      moments: Moment[];
      start: { isLoaded: boolean; file: string };
      /** Where the start picture lies once the change is over. */
      after: Box;
    } | null;
    /** Without a change of page: what shows right after a press on the start picture. */
    afterPress?: { hasStart: boolean; titleOpacity: number };
    /**
     * Halfway through a change of page: the opacity of the home page, which leaves for the names or comes back, and that
     * of its valley of the hours. Without `valley` that has no picture of its own.
     */
    fading?: { page: number; valley?: number };
  }
}

/**
 * Has the page of the hours tell of its start picture, and stop its change of page for a look at 250 and 375 ms.
 * Where the browser makes no change of page, presses as soon as the start picture shows: from here, a press could come
 * after the page has taken the picture away. A finger comes with a `pointerdown`, a screen reader only clicks a control.
 */
const watchArrival = (page: Page, path: string, press: 'pointerdown' | 'click') =>
  page.addInitScript(([path, press]) => {
    if (location.pathname !== path) return;

    window.hasShownStart = false;
    const startImage = () => document.querySelector<HTMLImageElement>('#start img');
    const isLoaded = () => !!startImage()?.complete && startImage()!.naturalWidth > 0;
    // Not `opacityProperty`, which also counts the opacity of a parent without a box of its own.
    const isStartVisible = () =>
      !!startImage()?.checkVisibility({ visibilityProperty: true }) &&
      Number(getComputedStyle(document.querySelector('#start')!).opacity) > 0;
    const look = () => {
      if (isStartVisible()) window.hasShownStart = true;
      if (window.change === null && !window.afterPress && isStartVisible() && isLoaded()) {
        // The way in has to end whatever a listener does.
        window.arrival!.onEnd(() => {
          throw new Error('A listener fails.');
        });
        if (press === 'click') document.querySelector<HTMLElement>('.hours .panel select')!.click();
        else startImage()!.dispatchEvent(new PointerEvent(press, { bubbles: true }));
        const title = document.querySelector('.hours .head')!;
        window.afterPress = { hasStart: isStartVisible(), titleOpacity: Number(getComputedStyle(title).opacity) };
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);

    addEventListener('pagereveal', async ({ viewTransition }) => {
      if (!viewTransition) return void (window.change = null);
      await viewTransition.ready;
      const picture = document.querySelector('#start picture');
      const name = picture ? getComputedStyle(picture).viewTransitionName : 'none';
      const animations = document
        .getAnimations()
        .filter(({ effect }) => (effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition'));
      const styleOf = (part: string) => getComputedStyle(document.documentElement, `::view-transition-${part}(${name})`);

      // Read from the style, because WebKit's screenshots of a change that stands still are wrong.
      const moments = [250, 375].map((time) => {
        for (const animation of animations) {
          animation.pause();
          animation.currentTime = time;
        }
        const { width, transform, transformOrigin } = styleOf('group');
        const { a, d, e, f } = new DOMMatrix(transform);
        const [x, y] = transformOrigin.split(' ').map(parseFloat);
        const [old, coming] = [styleOf('old'), styleOf('new')];
        return {
          left: e + x! * (1 - a),
          top: f + y! * (1 - d),
          width: parseFloat(width) * a,
          old: Number(old.opacity),
          new: Number(coming.opacity),
          blending: [old.mixBlendMode, coming.mixBlendMode, styleOf('image-pair').isolation],
        };
      });
      for (const animation of animations) animation.play();

      const start = { isLoaded: isLoaded(), file: startImage()?.currentSrc ?? '' };
      await viewTransition.finished;
      const { left, top, width } = picture!.getBoundingClientRect();
      window.change = { name, moments, start, after: { left, top, width } };
    });
  }, [path, press] as const);

/**
 * Has every page but that of the hours tell how the valley of the hours fades, halfway through its change of page, and
 * the home page how strong that valley is when the browser takes its picture, without what is around it.
 */
const watchFading = (page: Page, path: string) =>
  page.addInitScript((path) => {
    if (location.pathname === path) return;
    addEventListener('pageswap', () => {
      const valley = document.querySelector('.scene.time .valley');
      if (valley) sessionStorage.setItem('valley', getComputedStyle(valley).opacity);
    });
    addEventListener('pagereveal', async ({ viewTransition }) => {
      if (!viewTransition) return;
      const isNames = location.pathname.endsWith('/noms-et-origines/');
      // WebKit can begin the change when it has read only the top of the home page.
      const hasValley = isNames || !!document.querySelector('.scene.time .valley');
      await viewTransition.ready;
      const animations = document
        .getAnimations()
        .filter(({ effect }) => (effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition'));
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = 250;
      }
      const root = getComputedStyle(document.documentElement);
      const opacityOf = (name: string) => {
        const picture = `::view-transition-${isNames ? 'old' : 'new'}(${name})`;
        // Chromium can crash on the style of a picture that is not there. One that is there and not moved shows whole.
        const isMoved = animations.some(({ effect }) => (effect as KeyframeEffect).pseudoElement === picture);
        return isMoved ? Number(getComputedStyle(document.documentElement, picture).opacity) : 1;
      };
      const valley = hasValley ? opacityOf(root.getPropertyValue('--hours').trim()) : undefined;
      window.fading = { page: opacityOf(root.viewTransitionName), valley };
      for (const animation of animations) animation.play();
    });
  }, path);

/** Checks that the valley of the hours fades with the page around it, instead of standing over the other page. */
async function expectFading(page: Page, when: string) {
  await expect.poll(() => page.evaluate(() => window.fading), `the change of page ${when}`).toBeTruthy();
  const { page: around, valley = around } = (await page.evaluate(() => window.fading))!;
  expect(around, `the page is half gone ${when}`).toBeLessThan(0.9);
  expect(Math.abs(valley - around), `the valley fades with its page ${when}`).toBeLessThanOrEqual(0.05);
}

/** Scrolls to where only the evening picture of the hours shows, and tells where it lies and which file it is. */
const goToEvening = (page: Page) =>
  page.evaluate(async () => {
    const image = document.querySelector<HTMLImageElement>('.scene.time .evening img')!;
    const frame = () => new Promise(requestAnimationFrame);
    scrollTo({ top: document.querySelector('#time')!.getBoundingClientRect().top + scrollY, behavior: 'instant' });
    await frame();
    for (let steps = 0; Number(getComputedStyle(image).opacity) < 1; steps++) {
      if (steps === 300) throw new Error('The evening never shows alone.');
      scrollBy({ top: 4, behavior: 'instant' });
      await frame();
    }
    // Not `decode`, which now and then fails in Chromium on a picture that then loads.
    while (!image.complete || !image.naturalWidth) await frame();
    const { left, top, width } = image.getBoundingClientRect();
    const names = [];
    for (let at = image.parentElement!; at !== document.body; at = at.parentElement!) names.push(getComputedStyle(at).viewTransitionName);
    return { box: { left, top, width }, file: image.currentSrc, y: scrollY, names: names.filter((name) => name !== 'none') };
  });

/** Presses the button of the hours where it is: `click` would scroll the page first, to another light. */
async function pressButton(page: Page, name: string) {
  const button = page.locator('.scene.time').getByRole('link', { name, exact: true });
  await expect(button).toBeVisible({ timeout: 5000 });
  const { x, y, width, height } = (await button.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
}

function expectPlace(box: Box, home: Box, when: string) {
  for (const side of ['left', 'top', 'width'] as const) {
    expect(Math.abs(box[side] - home[side]), `${side} of the valley ${when}, from home`).toBeLessThanOrEqual(2);
  }
}

/** Checks that nothing of the way from home is left, and that all of the page shows and takes a click. */
async function expectWholePage(page: Page) {
  await expect(page.locator('#start, canvas.flight, .shield'), 'the parts of the way go').toHaveCount(0);
  const dim = () =>
    page
      .locator('.hours .scene > :not(astro-slot), .hours .view > *')
      .evaluateAll((parts) => parts.filter((part) => getComputedStyle(part).opacity !== '1').map((part) => part.className));
  await expect.poll(dim, 'parts of the page that do not show whole').toEqual([]);
  await page.locator('.hours .panel button').first().click({ trial: true });
}

/** Checks that the page of the hours has opened without the start picture, even for a moment. */
async function expectNoStart(page: Page, when: string) {
  await expect(page.locator('.hours h1')).toBeVisible();
  // The program of the page has started, and what it draws is on the screen.
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => window.hasShownStart), `a start picture ${when}`).toBe(false);
}

// In French on the phone, where the longer words push the valley of the home page further down.
for (const [where, tag, language, press] of [
  ['on a desktop', undefined, 'it', 'pointerdown'],
  ['on a phone', '@phone', 'fr', 'click'],
] as const) {
  test(`the valley of the home page becomes the start of the page of the hours ${where}, and back leads to the same place`, { tag }, async ({ page }) => {
    const { names, time } = texts[language].home.pages;
    const home = `/${language}/`;
    const path = `${home}heure-sur-les-montagnes/`;
    await watchArrival(page, path, press);
    await watchFading(page, path);
    // On a busy computer, Chromium often leaves the change of page out when it has never loaded the second page.
    await page.goto(path);
    await expectNoStart(page, 'after a typed address');
    await page.goto(home);
    await page.evaluate(() => document.fonts.ready);
    const valley = await goToEvening(page);

    await pressButton(page, time.button);
    await page.waitForURL(`**${path}`);

    await expect.poll(() => page.evaluate(() => window.change), 'the change of page').toBeTruthy();
    const { name, moments, start, after } = (await page.evaluate(() => window.change))!;
    // WebKit also gives a style for a picture that is not there, so the names tell whether both are.
    expect(valley.names, 'the name of the valley at home').toEqual([name]);
    const [halfway, later] = moments;
    expectPlace(halfway!, valley.box, 'halfway');
    expectPlace(after, valley.box, 'after the change');
    expect(halfway!.old, 'the valley that leaves is whole until halfway').toBe(1);
    for (const [when, moment] of Object.entries({ halfway, later })) {
      // More than one picture doubles the soft shadow, less lets the page shine through.
      expect(Math.abs(moment!.old + moment!.new - 1), `old and new make one picture ${when}`).toBeLessThanOrEqual(0.02);
      expect(moment!.blending, when).toEqual(['plus-lighter', 'plus-lighter', 'isolate']);
    }
    expect(start).toEqual({ isLoaded: true, file: valley.file });

    // The flight has its own test, and takes long on a busy computer without a graphics card.
    await page.keyboard.press('Shift');
    await expectWholePage(page);
    expect(await page.evaluate(() => window.hasShownStart)).toBe(true);

    await page.reload();
    await expectNoStart(page, 'after a reload');

    await page.goBack();
    await page.waitForURL(`**${home}`);
    await expect
      .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - valley.y), 'distance from the former place')
      .toBeLessThanOrEqual(2);
    await expectFading(page, 'on the way back');
    await page.goForward();
    await page.waitForURL(`**${path}`);
    await expectNoStart(page, 'on the way forward');

    // The valley of the hours stays behind when the visitor opens the names while the scenes begin to change.
    await withoutMap(page);
    await page.goto(`${home}noms-et-origines/`);
    await page.goto(home);
    await page.evaluate(async () => {
      const [names, time] = ['#names', '#time'].map((id) => document.querySelector(id)!.getBoundingClientRect().top + scrollY);
      scrollTo({ top: names! + (time! - names!) * 0.36, behavior: 'instant' });
      for (let frames = 0; frames < 2; frames++) await new Promise(requestAnimationFrame);
    });
    // Without `preventScroll` the page would go back to the scene of the names.
    const openNames = page.getByRole('link', { name: names.button, exact: true, includeHidden: true });
    await openNames.evaluate((link) => link.focus({ preventScroll: true }));
    await page.keyboard.press('Enter');
    await page.waitForURL(`**${home}noms-et-origines/`);
    await expectFading(page, 'to the names');
    expect(Number(await page.evaluate(() => sessionStorage.getItem('valley') ?? 1)), 'the valley is as weak as on the home page').toBeLessThan(0.1);

    // A browser that does not change one page into the other shows the start picture too, and a press takes it away at once.
    await page.goto(home);
    await goToEvening(page);
    await page.addStyleTag({ content: '@view-transition { navigation: none }' });
    await pressButton(page, time.button);
    await page.waitForURL(`**${path}`);
    await expect.poll(() => page.evaluate(() => window.afterPress), `a ${press} on the start picture`).toEqual({ hasStart: false, titleOpacity: 1 });
    expect(await page.evaluate(() => window.change), 'no change of page').toBeNull();
    await expectWholePage(page);
  });
}
