import { test, type Page } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { withoutMap } from '../component/filter-forms';
import {
  expect,
  expectMap,
  expectStillToStay,
  firstFrameOf,
  holdMap,
  isValley,
  keepFirstFrame,
  measure,
  otherShade,
  outlineDistance,
  patience,
  photographStill,
  pixelsOf,
  stillOf,
} from '../component/map';
import { withoutWebGL2 } from '../component/name-list';

test.describe.configure({ timeout: 4 * patience });
test.use({ actionTimeout: patience, navigationTimeout: patience });

const texts = { it, fr };

/** The scenes whose valley becomes the start of their page. */
type SceneName = 'time' | 'seaOfClouds';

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
  /** Of the two and of the box in which they move. */
  heights: { old: number; new: number; box: number };
}

declare global {
  interface Window {
    /** Whether the start picture has been on the screen since the page began to load. */
    hasShownStart: boolean;
    /** Whether it is on the screen now, and whether its file is there. */
    isStartVisible(): boolean;
    isStartLoaded(): boolean;
    /** What the change of page looked like; `undefined` until it has run, `null` when the browser made none. */
    change?: {
      /** By which the browser finds the same valley on both pages. */
      name: string;
      moments: Moment[];
      start: { isLoaded: boolean; file: string };
      /** Where the start picture lies once the change is over. */
      after: Box;
      /** Whether the page asked for the heights of its map before the change was over. */
      startsMap: boolean;
      /** How many panels show during the change, over which the picture would move. */
      panels: number;
      /** The names of all parts of this page that the browser moves or fades by themselves. */
      parts: string[];
      /** The pictures of the change that move or fade. */
      animated: string[];
      /** Whether the map of the page that leaves shows during the change. */
      isMapShown: boolean;
    } | null;
    /** Without a change of page: what shows right after a press on the start picture. */
    afterPress?: { hasStart: boolean; titleOpacity: number };
    /**
     * Halfway through a change of page: the opacity of the home page, which leaves for the names or comes back, and that
     * of the valley of one of its scenes. Without `valley` that has no picture of its own.
     */
    fading?: { page: number; valley?: number };
  }
}

/**
 * Has the page at `path` tell whether its start picture has shown, and stop its change of page for a look at some
 * milliseconds of it.
 */
const watchStart = (page: Page, path: string, image: string, times: number[]) =>
  page.addInitScript(([path, selector, times]) => {
    if (location.pathname !== path) return;

    window.hasShownStart = false;
    let startsMap = false;
    const ask = window.fetch;
    window.fetch = (...request) => {
      startsMap ||= `${request[0]}`.endsWith('heights.bin');
      return ask(...request);
    };
    const startImage = () => document.querySelector<HTMLImageElement>(selector);
    const isShown = (element: Element) => {
      if (!element.checkVisibility({ visibilityProperty: true })) return false;
      // Not `opacityProperty`, which also counts the opacity of a parent without a box of its own.
      for (let at = element; at.tagName !== 'MAIN'; at = at.parentElement!) {
        const { display, opacity } = getComputedStyle(at);
        if (display !== 'contents' && Number(opacity) === 0) return false;
      }
      return true;
    };
    window.isStartVisible = () => !!startImage() && isShown(startImage()!);
    window.isStartLoaded = () => !!startImage()?.complete && startImage()!.naturalWidth > 0;
    const look = () => {
      if (window.isStartVisible()) window.hasShownStart = true;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);

    // For the page that comes next.
    addEventListener('pageswap', () => {
      sessionStorage.setItem('start', `${window.isStartVisible()}`);
      const map = document.querySelector('canvas.map');
      sessionStorage.setItem('map', map ? getComputedStyle(map).viewTransitionName : '');
    });
    addEventListener('pagereveal', async ({ viewTransition }) => {
      if (!viewTransition) return void (window.change = null);
      await viewTransition.ready;
      const nameOf = (element: Element) => getComputedStyle(element).viewTransitionName;
      let picture: Element = startImage() ?? document.documentElement;
      while (nameOf(picture) === 'none') picture = picture.parentElement!;
      const name = nameOf(picture);
      const animations = document
        .getAnimations()
        .filter(({ effect }) => (effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition'));
      const styleOf = (part: string) => getComputedStyle(document.documentElement, `::view-transition-${part}(${name})`);

      // Read from the style, because WebKit's screenshots of a change that stands still are wrong.
      const moments = times.map((time) => {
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
          heights: { old: parseFloat(old.height), new: parseFloat(coming.height), box: parseFloat(styleOf('group').height) },
        };
      });
      const panels = [...document.querySelectorAll('main .glass')].filter(isShown).length;
      const parts = [...document.querySelectorAll('*')].filter((part) => part.checkVisibility()).map(nameOf).filter((name) => name !== 'none');
      const animated = animations.map(({ effect }) => (effect as KeyframeEffect).pseudoElement!);
      const map = sessionStorage.getItem('map');
      // Without a name of its own the map is a part of its page, which fades. A picture that does not show has no animation.
      const isMapShown = map === 'none' || animated.includes(`::view-transition-old(${map})`);
      for (const animation of animations) animation.play();

      const start = { isLoaded: window.isStartLoaded(), file: startImage()?.currentSrc ?? '' };
      await viewTransition.finished;
      const { left, top, width } = picture.getBoundingClientRect();
      window.change = { name, moments, start, after: { left, top, width }, startsMap, panels, parts, animated, isMapShown };
    });
  }, [path, image, times] as const);

/** Waits until the change of page is over, and tells what it looked like. */
async function changeOf(page: Page) {
  await expect.poll(() => page.evaluate(() => window.change), 'the change of page').toBeTruthy();
  return (await page.evaluate(() => window.change))!;
}

/**
 * Where the browser makes no change of page, presses as soon as the start picture of the hours shows: from here, a press
 * could come after the page has taken the picture away. A finger comes with a `pointerdown`, a screen reader only clicks
 * a control. Goes with `watchStart`.
 */
const pressAtOnce = (page: Page, path: string, press: 'pointerdown' | 'click') =>
  page.addInitScript(([path, press]) => {
    if (location.pathname !== path) return;

    const look = () => {
      if (window.change === null && !window.afterPress && window.isStartVisible() && window.isStartLoaded()) {
        // The way in has to end whatever a listener does.
        window.arrival!.onEnd(() => {
          throw new Error('A listener fails.');
        });
        if (press === 'click') document.querySelector<HTMLElement>('.hours .panel select')!.click();
        else document.querySelector('#start img')!.dispatchEvent(new PointerEvent(press, { bubbles: true }));
        const title = document.querySelector('.hours .head')!;
        window.afterPress = { hasStart: window.isStartVisible(), titleOpacity: Number(getComputedStyle(title).opacity) };
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, [path, press] as const);

/**
 * Has every page but the one at `path`, which the scene opens, tell how the valley of the scene fades, halfway through
 * its change of page, and the home page how strong that valley is when the browser takes its picture, without what is
 * around it. `property` holds the name of the valley.
 */
const watchFading = (page: Page, path: string, scene: SceneName, property: string) =>
  page.addInitScript(([path, scene, property]) => {
    if (location.pathname === path) return;
    addEventListener('pageswap', () => {
      const valley = document.querySelector(`.scene.${scene} .valley`);
      if (valley) sessionStorage.setItem('valley', getComputedStyle(valley).opacity);
    });
    addEventListener('pagereveal', async ({ viewTransition }) => {
      if (!viewTransition) return;
      const isNames = location.pathname.endsWith('/noms-et-origines/');
      // WebKit can begin the change when it has read only the top of the home page.
      const hasValley = isNames || !!document.querySelector(`.scene.${scene} .valley`);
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
      const valley = hasValley ? opacityOf(root.getPropertyValue(property).trim()) : undefined;
      window.fading = { page: opacityOf(root.viewTransitionName), valley };
      for (const animation of animations) animation.play();
    });
  }, [path, scene, property] as const);

/** Checks that the valley of the scene fades with the page around it, instead of standing over the other page. */
async function expectFading(page: Page, when: string) {
  await expect.poll(() => page.evaluate(() => window.fading), `the change of page ${when}`).toBeTruthy();
  const { page: around, valley = around } = (await page.evaluate(() => window.fading))!;
  expect(around, `the page is half gone ${when}`).toBeLessThan(0.9);
  expect(Math.abs(valley - around), `the valley fades with its page ${when}`).toBeLessThanOrEqual(0.05);
}

/** Scrolls to where only the last picture of a scene shows, and tells where it lies and which file it is. */
const goToLast = (page: Page, scene: SceneName) =>
  page.evaluate(async (scene) => {
    const image = [...document.querySelectorAll<HTMLImageElement>(`.scene.${scene} .valley img`)].at(-1)!;
    const frame = () => new Promise(requestAnimationFrame);
    scrollTo({ top: document.querySelector(`#${scene}`)!.getBoundingClientRect().top + scrollY, behavior: 'instant' });
    await frame();
    for (let steps = 0; Number(getComputedStyle(image).opacity) < 1; steps++) {
      if (steps === 300) throw new Error('The last picture never shows alone.');
      scrollBy({ top: 4, behavior: 'instant' });
      await frame();
    }
    // Not `decode`, which now and then fails in Chromium on a picture that then loads.
    while (!image.complete || !image.naturalWidth) await frame();
    const { left, top, width } = image.getBoundingClientRect();
    const names = [];
    for (let at = image.parentElement!; at !== document.body; at = at.parentElement!) names.push(getComputedStyle(at).viewTransitionName);
    return { box: { left, top, width }, file: image.currentSrc, y: scrollY, names: names.filter((name) => name !== 'none') };
  }, scene);

/** Presses the button of a scene where it is: `click` would scroll the page first, to another picture. */
async function pressButton(page: Page, scene: SceneName, name: string) {
  const button = page.locator(`.scene.${scene}`).getByRole('link', { name, exact: true });
  await expect(button).toBeVisible({ timeout: 5000 });
  const { x, y, width, height } = (await button.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
}

/**
 * Opens the names while one scene of the home page begins to change into another, whose valley has to stay behind.
 * Goes with `watchFading`.
 */
async function leaveForNames(page: Page, language: keyof typeof texts, from: string, to: SceneName) {
  await page.goto(`/${language}/`);
  await page.evaluate(async (scenes) => {
    const [from, to] = scenes.map((id) => document.querySelector(`#${id}`)!.getBoundingClientRect().top + scrollY);
    scrollTo({ top: from! + (to! - from!) * 0.36, behavior: 'instant' });
    for (let frames = 0; frames < 2; frames++) await new Promise(requestAnimationFrame);
  }, [from, to]);
  // Without `preventScroll` the page would go back to the scene of the names.
  const openNames = page.getByRole('link', { name: texts[language].home.pages.names.button, exact: true, includeHidden: true });
  await openNames.evaluate((link) => link.focus({ preventScroll: true }));
  await page.keyboard.press('Enter');
  await page.waitForURL(`**/${language}/noms-et-origines/`);
  await expectFading(page, 'to the names');
  expect(Number(await page.evaluate(() => sessionStorage.getItem('valley') ?? 1)), 'the valley is as weak as on the home page').toBeLessThan(0.1);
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
    const { time } = texts[language].home.pages;
    const home = `/${language}/`;
    const path = `${home}heure-sur-les-montagnes/`;
    await watchStart(page, path, '#start img', [250, 375]);
    await pressAtOnce(page, path, press);
    await watchFading(page, path, 'time', '--hours');
    // On a busy computer, Chromium often leaves the change of page out when it has never loaded the second page.
    await page.goto(path);
    await expectNoStart(page, 'after a typed address');
    await page.goto(home);
    await page.evaluate(() => document.fonts.ready);
    const valley = await goToLast(page, 'time');

    await pressButton(page, 'time', time.button);
    await page.waitForURL(`**${path}`);

    const { name, moments, start, after } = await changeOf(page);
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
    await leaveForNames(page, language, 'names', 'time');

    // A browser that does not change one page into the other shows the start picture too, and a press takes it away at once.
    await page.goto(home);
    await goToLast(page, 'time');
    await page.addStyleTag({ content: '@view-transition { navigation: none }' });
    await pressButton(page, 'time', time.button);
    await page.waitForURL(`**${path}`);
    await expect.poll(() => page.evaluate(() => window.afterPress), `a ${press} on the start picture`).toEqual({ hasStart: false, titleOpacity: 1 });
    expect(await page.evaluate(() => window.change), 'no change of page').toBeNull();
    await expectWholePage(page);
  });
}

type Edges = Record<'left' | 'top' | 'right' | 'bottom', number>;

/** How far in the valley of a picture begins and ends in its box, as shares of the box. */
async function edgesOf(photo: string, box?: { left: number; top: number; width: number; height: number }): Promise<Edges> {
  const { data, width, height } = await pixelsOf(photo);
  const { left, top, width: across, height: down } = box ?? { left: 0, top: 0, width, height };
  const edges = { left: Infinity, top: Infinity, right: 0, bottom: 0 };
  for (let at = 0; at < width * height; at++) {
    if (!isValley(data, at)) continue;
    const [x, y] = [at % width, Math.floor(at / width)];
    edges.left = Math.min(edges.left, (x - left) / across);
    edges.top = Math.min(edges.top, (y - top) / down);
    edges.right = Math.max(edges.right, (x + 1 - left) / across);
    edges.bottom = Math.max(edges.bottom, (y + 1 - top) / down);
  }
  return edges;
}

/** Waits until the program of the page on the sea of clouds shows this cloud top, and what it draws is on the screen. */
async function expectClouds(page: Page, top: number) {
  await expect(page.getByRole('slider', { name: it.clouds.cloudTop.label, exact: true })).toHaveValue(`${top}`);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** How much of what lies behind the two pictures of a change they hide together. */
const coverOf = ({ old, new: coming, blending }: Moment) =>
  blending[1] === 'plus-lighter' ? old + coming : 1 - (1 - old) * (1 - coming);

const screens = {
  'a desktop': { width: 1440, height: 900, picture: 'wide' },
  'a phone': { width: 390, height: 844, picture: 'small' },
  'a phone on its side': { width: 667, height: 375, picture: 'low' },
  'a low window': { width: 1024, height: 480, picture: 'low' },
};

test('the clouds of the home page grow into the page of the sea of clouds, and "All pages" leads back to the same place', async ({ page }) => {
  test.setTimeout(8 * patience);
  const path = '/it/mer-de-nuages/';
  const { button } = it.home.pages.seaOfClouds;
  // Nothing here waits for the map but the steps that look at it.
  const holdHeights = () => holdMap(page, 'raised-heights.bin');
  // The clouds then stand still, or a computer without a graphics card would draw them all the time.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await watchStart(page, path, 'main picture img', [0, 250, 500]);
  await watchStart(page, '/it/', '.scene.seaOfClouds .valley picture:last-child img', [0, 500]);
  await watchFading(page, path, 'seaOfClouds', '--clouds');
  await keepFirstFrame(page);

  const edges: Record<string, Edges> = {};
  // Without the places the map has neither names nor points, as the still picture.
  await page.route('**/data/above.json', () => {});
  for (const [screen, { picture, ...size }] of Object.entries(screens)) {
    await test.step(`on ${screen} the first frame of the map comes where the still picture lies, and takes its place`, async () => {
      await page.setViewportSize(size);
      const release = await holdHeights();
      await page.goto(path);
      // Until then the foot can have another height, and with it the room above it.
      await page.evaluate(() => document.fonts.ready);
      const still = await photographStill(page);
      await expectStillToStay(page);
      const isUnder = await stillOf(page).evaluate((image) => {
        const { left, top, width, height } = image.getBoundingClientRect();
        const there = document.elementsFromPoint(left + width / 2, top + height / 2);
        return there.indexOf(image) > there.indexOf(document.querySelector('canvas.map')!);
      });
      expect.soft(isUnder, 'the still picture lies under the canvas').toBe(true);

      // The small and the low picture look alike, but the low one is lighter.
      const expectFile = (format: string) =>
        expect
          .poll(() => stillOf(page).evaluate((image: HTMLImageElement) => window.isStartLoaded() && image.currentSrc.split('/').at(-1)))
          .toMatch(new RegExp(`^clouds-map-${picture}\\..*${format}$`));
      await expectFile('avif');
      // As in a browser that does not know this format.
      await stillOf(page).evaluate((image) => image.parentElement!.querySelectorAll('[type="image/avif"]').forEach((source) => source.remove()));
      await expectFile('webp');
      const other = await photographStill(page);
      edges[screen] = await edgesOf(other, await stillOf(page).evaluate((image) => image.getBoundingClientRect().toJSON()));

      release();
      await expectMap(page);
      const frame = await firstFrameOf(page);
      // On a Mac, WebKit paints an AVIF a little lower than a WebP in the same box.
      for (const [format, photo, most, mostOther] of [['WebP', other, 2, 0.02], ['AVIF', still, 4, 0.04]] as const) {
        // The clouds end so softly in places that a few points of their outline can jump.
        expect.soft(await outlineDistance(frame, photo, 0.95), `pixels between the outlines, ${format}`).toBeLessThanOrEqual(most);
        expect.soft(await otherShade(frame, photo), `the share with another shade, such as other clouds, ${format}`).toBeLessThan(mostOther);
        expect.soft((await measure(photo)).red, `the share of a river, ${format}`).toBe(0);
      }
      await expect.soft.poll(() => page.evaluate(() => window.isStartVisible()), 'the still picture under the map').toBe(false);
    });
  }
  await page.unroute('**/data/above.json');
  await page.setViewportSize({ width: 1440, height: 900 });

  let valley: Awaited<ReturnType<typeof goToLast>>;
  await test.step('the valley of the home page changes into the still picture', async () => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const release = await holdHeights();
    await page.goto('/it/');
    await page.evaluate(() => document.fonts.ready);
    valley = await goToLast(page, 'seaOfClouds');
    await pressButton(page, 'seaOfClouds', button);
    await page.waitForURL(`**${path}`);

    const { name, moments, after, startsMap, panels } = await changeOf(page);
    // WebKit also gives a style for a picture that is not there, so the names tell whether both are.
    expect.soft(valley.names, 'the name of the valley at home').toEqual([name]);
    const [first, halfway, last] = moments as [Moment, Moment, Moment];
    expectPlace(first, valley.box, 'as the change begins');
    expectPlace(last, after, 'as the change ends');
    expect.soft(Math.abs(coverOf(halfway) - 1), 'old and new make one picture').toBeLessThanOrEqual(0.02);
    for (const side of ['old', 'new'] as const) {
      expect.soft(Math.abs(halfway.heights[side] - halfway.heights.box), `${side}: as high as the box`).toBeLessThanOrEqual(1);
    }
    expect.soft(last.old, 'the valley of the home page is gone as the change ends').toBeLessThanOrEqual(0.02);
    expect.soft(panels, 'panels over which the valley moves').toBe(0);
    // No browser waits for the file of the picture before it changes the page, so it may come during the change.
    await expect.soft.poll(() => page.evaluate(() => window.isStartLoaded() && window.isStartVisible()), 'the still picture shows after the change').toBe(true);
    // Here the whole page comes at once. Over a slow line a browser may draw it before it has read the picture.
    const isAwaited = await stillOf(page).evaluate((image) => !!document.querySelector(`link[rel="expect"][blocking="render"][href="#${image.id}"]`));
    expect.soft(isAwaited, 'the browser draws the page only once it knows the still picture').toBe(true);
    // Building the map would stop the valley on its way, so the map begins afterwards.
    expect.soft(startsMap, 'the map begins during the change').toBe(false);

    // The browser lays the one box on the other, whatever is in them.
    const file = await page.request.get(valley.file);
    const atHome = await edgesOf(`data:image/avif;base64,${(await file.body()).toString('base64')}`);
    for (const [screen, own] of Object.entries(edges)) {
      for (const side of ['left', 'top', 'right', 'bottom'] as const) {
        expect.soft(Math.abs(own[side] - atHome[side]), `${side} of the valley in the still picture on ${screen}, from home`).toBeLessThan(0.01);
      }
    }

    // Clouds that move keep a computer without a graphics card too busy for the steps that follow.
    await page.getByRole('button', { name: it.clouds.cloudTop.pause, exact: true }).click();
    release();
    await expectMap(page);
  });

  await test.step('"All pages" leads back to the same place, and the valley moves back', async () => {
    const still: Box = await stillOf(page).evaluate((image) => image.getBoundingClientRect().toJSON());
    await expect.poll(() => page.evaluate(() => window.isStartVisible()), 'the still picture under the map').toBe(false);
    await page.getByRole('link', { name: it.frame.allPages, exact: true }).click();
    await page.waitForURL('**/it/');
    // Hidden, it would leave an empty box to the browser, in which nothing moves back.
    expect.soft(await page.evaluate(() => sessionStorage.getItem('start')), 'the still picture shows for the way back').toBe('true');
    await expect
      .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - valley.y), 'distance from the former place')
      .toBeLessThanOrEqual(2);
    const { moments, isMapShown } = await changeOf(page);
    const [first, last] = moments as [Moment, Moment];
    expect.soft(isMapShown, 'the map stands still under the valley that moves').toBe(false);
    expectPlace(first, still, 'as the change back begins');
    expectPlace(last, valley.box, 'as the change back ends');
  });

  await test.step('on the way to another page the valley under the clouds stays behind', async () => {
    await withoutMap(page);
    await page.goto('/it/noms-et-origines/');
    await leaveForNames(page, 'it', 'fourThousanders', 'seaOfClouds');
  });

  await test.step('for who wants less motion, the browser makes no change', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/it/');
    await goToLast(page, 'seaOfClouds');
    await pressButton(page, 'seaOfClouds', button);
    await page.waitForURL(`**${path}`);
    await expectClouds(page, 1500);
    expect.soft(await page.evaluate(() => window.change), 'a change of page').toBeNull();
    expect.soft(await page.evaluate(() => window.hasShownStart), 'the still picture shows').toBe(true);
  });

  await test.step('a link with 2,700 m never shows the still picture, also when the heights come late', async () => {
    const release = await holdHeights();
    // From the same page the browser would only change the part after `#`.
    await page.goto('about:blank');
    await page.goto(`${path}#2700`);
    await expectClouds(page, 2700);
    expect.soft(await page.evaluate(() => window.hasShownStart), 'before the heights come').toBe(false);
    release();
    await expectMap(page);
    expect.soft(await page.evaluate(() => window.hasShownStart), 'until the map is there').toBe(false);
  });

  await withoutWebGL2(page);
  // The page says so only once it has tried to start the map.
  const message = page.getByText(it.clouds.map.notAvailable, { exact: true });
  await test.step('without WebGL2 the still picture shows only at 1,500 m', async () => {
    await page.goto('about:blank');
    await page.goto(path);
    await expect(message).toBeVisible();
    await expectStillToStay(page);
    const slider = page.getByRole('slider', { name: it.clouds.cloudTop.label, exact: true });
    for (const [top, isVisible] of [['1510', false], ['1500', true]] as const) {
      await slider.fill(top);
      await expect.soft.poll(() => page.evaluate(() => window.isStartVisible()), `the still picture at ${top} m`).toBe(isVisible);
      await expect(message).toBeVisible();
    }

    // An address with something else after `#` opens at the usual cloud top.
    await page.goto('about:blank');
    await page.goto(`${path}#clouds`);
    await expect(message).toBeVisible();
    await expectClouds(page, 1500);
    expect.soft(await page.evaluate(() => window.isStartVisible()), 'the still picture after an address without a cloud top').toBe(true);
  });

  await test.step('at 2,700 m the valley of the home page goes with its page, and no still picture shows', async () => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/it/');
    await goToLast(page, 'seaOfClouds');
    // As when a visitor who has moved the slider goes back, and forward again.
    await page.locator('.scene.seaOfClouds a').evaluate((link: HTMLAnchorElement) => (link.href += '#2700'));
    await pressButton(page, 'seaOfClouds', button);
    await page.waitForURL(`**${path}#2700`);
    expect.soft((await changeOf(page)).animated, 'what fades').toContain('::view-transition-old(clouds-it)');
    await expect(message).toBeVisible();
    expect.soft(await page.evaluate(() => window.hasShownStart), 'a picture of other clouds on the way or without the map').toBe(false);
  });

  await test.step('a change of language moves nothing, and at 2,700 m never shows the still picture', async () => {
    const inFrench = '/fr/mer-de-nuages/';
    // Without moments to look at: Chromium can crash on the style of a picture that is not there.
    await watchStart(page, inFrench, 'main picture img', []);
    // On a busy computer, Chromium often leaves the change of page out when it has never loaded the second page.
    await page.goto(inFrench);
    for (const top of [1500, 2700]) {
      await page.goto('about:blank');
      await page.goto(`${path}#${top}`);
      await expectClouds(page, top);
      await page.getByRole('navigation').getByRole('link', { name: fr.frame.languageName, exact: true }).click();
      await page.waitForURL(`**${inFrench}#${top}`);
      const { animated, parts } = await changeOf(page);
      await expect(page.getByRole('slider', { name: fr.clouds.cloudTop.label, exact: true })).toHaveValue(`${top}`);
      expect.soft(animated.filter((part) => part.includes('clouds')), `pictures that move or fade at ${top} m`).toEqual([]);
      if (top === 1500) continue;
      // The canvas too has to fade with the page then: there is no still picture under it.
      expect.soft(parts, 'the parts of the page').toEqual(['page-fr']);
      expect.soft(await page.evaluate(() => window.hasShownStart), 'a picture of other clouds as the language changes').toBe(false);
    }
  });

  await test.step('the valley in the clouds moves only from its scene, and that of the names goes with its page', async () => {
    const inFrench = '/fr/mer-de-nuages/';
    await watchStart(page, '/fr/', '.scene.seaOfClouds .valley img', []);
    await page.goto('/fr/');
    // Without the home page behind it, "All pages" leads to the top.
    await page.goto('about:blank');
    await page.goto(inFrench);
    await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
    await page.getByRole('link', { name: fr.frame.allPages, exact: true }).click();
    await page.waitForURL('**/fr/');
    const { animated: there } = await changeOf(page);
    expect.soft(there, 'the clouds fade').toContain('::view-transition-old(clouds-fr)');
    expect.soft(there, 'the clouds move').not.toContain('::view-transition-group(clouds-fr)');

    await page.goBack();
    await page.waitForURL(`**${inFrench}`);
    const { animated: back } = await changeOf(page);
    expect.soft(back, 'the valley of the names fades').toContain('::view-transition-old(valley-fr)');
    expect.soft(back, 'the clouds move on the way back').not.toContain('::view-transition-group(clouds-fr)');

    // The home page opens at its top again, but the visitor scrolls to the scene before they leave.
    await page.goForward();
    await page.waitForURL('**/fr/');
    await changeOf(page);
    await goToLast(page, 'seaOfClouds');
    await pressButton(page, 'seaOfClouds', fr.home.pages.seaOfClouds.button);
    await page.waitForURL(`**${inFrench}`);
    expect.soft((await changeOf(page)).animated, 'the clouds move from their scene').toContain('::view-transition-group(clouds-fr)');
  });

  await test.step('the map also starts in a browser that changes no pages, and in a page that opens out of sight', async () => {
    await page.addInitScript(() => {
      const { search } = location;
      if (search === '?no-change') delete (window as Partial<Window>).onpagereveal;
      if (search === '?out-of-sight') Object.defineProperty(document, 'hidden', { value: true });
      if (search) addEventListener('pagereveal', (event) => event.stopImmediatePropagation());
    });
    for (const search of ['?no-change', '?out-of-sight']) {
      await page.goto(path + search);
      await expect.soft(message, search).toBeVisible();
    }
  });
});
