import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { languages, type Language } from '../../src/languages';
import drawn from '../../src/pictures/lines.json' with { type: 'json' };
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

const texts = { it, fr, en };
type Scene = keyof typeof it.home.pages;
const scenes = Object.keys(it.home.pages) as Scene[];
const unbuilt = scenes.filter((scene) => scene !== 'names');

const separator = { it: '\\.', fr: '\\s', en: ',' };
/** Fits 2365 as `2.365`, `2 365` or `2,365`. */
const written = (language: Language, value: number) =>
  `${Math.floor(value / 1000)}${separator[language]}${String(value % 1000).padStart(3, '0')}`;
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Opens the home page as a browser without scroll animations shows it: such a browser skips these properties. */
async function openPlain(page: Page, language: Language, edit = (body: string) => body) {
  await page.route('**/*', async (route) => {
    if (!['document', 'stylesheet'].includes(route.request().resourceType())) return route.fallback();
    const response = await route.fetch();
    const body = (await response.text()).replace(/(?<![\w-])(animation-(timeline|range)|(scroll|view)-timeline)/g, 'unknown-$1');
    await route.fulfill({ response, body: edit(body) });
  });
  await page.goto(`/${language}/`);
  await page.evaluate(() => document.fonts.ready);
}

const title = (page: Page, language: Language, scene: Scene) =>
  page.getByRole('main').getByRole('heading', { name: texts[language].home.pages[scene].title, exact: true });

/** The smallest part of the page that holds the title and a picture. */
const sceneOf = (page: Page, language: Language, scene: Scene) =>
  title(page, language, scene).locator('xpath=ancestor::*[.//picture][1]');

const pictureOf = (page: Page, language: Language, scene: Scene) =>
  sceneOf(page, language, scene).locator('picture img:visible');

const deadButton = (page: Page, language: Language, scene: Scene) =>
  sceneOf(page, language, scene).getByRole('button');

/** Scrolls to every picture, because each one loads only then. */
async function loadPictures(page: Page, language: Language) {
  for (const scene of scenes) {
    const picture = pictureOf(page, language, scene);
    await expect(picture, scene).toHaveCount(1);
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { message: `${scene} has its picture` })
      .toBe(true);
    await picture.evaluate((img: HTMLImageElement) => img.decode());
  }
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the element lies on the whole page, not in the window. */
const boxOf = (target: Locator): Promise<Box> =>
  target.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x: x + scrollX, y: y + scrollY, width, height };
  });

const apart = (a: Box, b: Box) =>
  a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;

type Colour = [red: number, green: number, blue: number];

/** What the visitor sees in `box`, as a function from a point of the page to its colour. */
async function look(page: Page, box: Box) {
  const x = Math.floor(box.x);
  const y = Math.floor(box.y);
  const width = Math.ceil(box.x + box.width) - x;
  const height = Math.ceil(box.y + box.height) - y;
  const png = await page.screenshot({ clip: { x, y, width, height }, fullPage: true, animations: 'disabled' });
  const encoded = await page.evaluate(async (address) => {
    const image = await createImageBitmap(await (await fetch(address)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let text = '';
    for (let start = 0; start < data.length; start += 32768) text += String.fromCharCode(...data.subarray(start, start + 32768));
    return btoa(text);
  }, `data:image/png;base64,${png.toString('base64')}`);
  const data = Buffer.from(encoded, 'base64');
  expect(data.length).toBe(width * height * 4);

  return (pageX: number, pageY: number): Colour => {
    const column = Math.floor(pageX) - x;
    const row = Math.floor(pageY) - y;
    if (column < 0 || row < 0 || column >= width || row >= height) return [NaN, NaN, NaN];
    const at = (row * width + column) * 4;
    return [data[at]!, data[at + 1]!, data[at + 2]!];
  };
}

/** `look` twice: as the page is, and with `css` on top. */
async function lookWithout(page: Page, box: Box, css: string) {
  const before = await look(page, box);
  const style = await page.addStyleTag({ content: css });
  const after = await look(page, box);
  await style.evaluate((element) => (element as HTMLStyleElement).remove());
  return [before, after] as const;
}

const difference = (a: Colour, b: Colour) => Math.max(...a.map((value, channel) => Math.abs(value - b[channel]!)));
const isRed = ([red, green, blue]: Colour) => red - Math.max(green, blue) > 60;

function contrast(a: Colour, b: Colour) {
  const [dark, light] = [a, b]
    .map((colour) => {
      const [red, green, blue] = colour.map((value) =>
        value <= 10.31475 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    })
    .sort((one, other) => one - other);
  return (light! + 0.05) / (dark! + 0.05);
}

type Point = [x: number, y: number];

const pointsOf = (path: string): Point[] =>
  [...path.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);

const withoutDrawing = 'main svg, main svg * { visibility: hidden !important }';

/** The drawn layer of a scene: what the page looks like with it but not without it. */
async function drawingOf(page: Page, language: Language, scene: Scene) {
  const picture = await boxOf(pictureOf(page, language, scene));
  // The arc of the sun reaches below the picture.
  const box = { ...picture, height: picture.height * 1.15 };
  const [whole, bare] = await lookWithout(page, box, withoutDrawing);

  /** The place on the page of a point in the coordinates of `lines.json`. */
  const place = ([x, y]: Point): Point => [picture.x + (x / 1000) * picture.width, picture.y + (y / 604.7) * picture.height];
  const isDrawn = (x: number, y: number, fits: (colour: Colour) => boolean) =>
    difference(whole(x, y), bare(x, y)) > 25 && fits(whole(x, y));

  return {
    place,
    /** The share of `points` with something drawn at most `reach` pixels away. */
    share(points: Point[], { reach = 2, fits = (_: Colour): boolean => true } = {}) {
      expect(points.length).toBeGreaterThan(0);
      const hits = points.map(place).filter(([x, y]) => {
        for (let dx = -reach; dx <= reach; dx++) {
          for (let dy = -reach; dy <= reach; dy++) if (isDrawn(x + dx, y + dy, fits)) return true;
        }
        return false;
      });
      return hits.length / points.length;
    },
    /** How many pixels are drawn, without those close to `points`. */
    count(fits: (colour: Colour) => boolean, { points = [] as Point[] } = {}) {
      const near = new Set<string>();
      const reach = 6;
      for (const [x, y] of points.map(place)) {
        for (let dx = -reach; dx <= reach; dx++) {
          for (let dy = -reach; dy <= reach; dy++) near.add(`${Math.floor(x + dx)} ${Math.floor(y + dy)}`);
        }
      }
      let count = 0;
      for (let y = box.y + 1; y < box.y + box.height - 1; y++) {
        for (let x = box.x + 1; x < box.x + box.width - 1; x++) {
          if (isDrawn(x, y, fits) && !near.has(`${Math.floor(x)} ${Math.floor(y)}`)) count++;
        }
      }
      return count;
    },
    /** How much of the picture the drawing covers. */
    cover() {
      return this.count(() => true) / (picture.width * picture.height);
    },
  };
}

/** Every text on the drawn layer that shows, with its box on the page. */
const labelsOf = (page: Page, language: Language, scene: Scene) =>
  sceneOf(page, language, scene)
    .locator('svg text:visible')
    .evaluateAll((labels) =>
      labels.map((label) => {
        const { x, y, width, height } = label.getBoundingClientRect();
        return { text: label.textContent!.replace(/\s+/g, ' ').trim(), box: { x: x + scrollX, y: y + scrollY, width, height } };
      }),
    );

/** Fails when a name on a picture is cut off, too small to read, or lies over another. */
async function expectWholeLabels(page: Page, language: Language) {
  for (const scene of scenes) {
    const labels = await labelsOf(page, language, scene);
    for (const [index, { text, box }] of labels.entries()) {
      expect(box.height, `${text} in ${scene} is large enough`).toBeGreaterThan(11);
      expect(box.x, `${text} in ${scene} is whole`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${text} in ${scene} is whole`).toBeLessThanOrEqual(page.viewportSize()!.width);
      for (const other of labels.slice(index + 1)) {
        expect(apart(box, other.box), `${text} and ${other.text} in ${scene} lie apart`).toBe(true);
      }
    }
  }
}

function distance([x, y]: Point, box: Box) {
  return Math.hypot(Math.max(box.x - x, 0, x - box.x - box.width), Math.max(box.y - y, 0, y - box.y - box.height));
}

for (const language of languages) {
  const { frame, home } = texts[language];

  test(`the eight pages stand one below the other in ${language}`, async ({ page }) => {
    await openPlain(page, language);
    await loadPictures(page, language);
    const names: { id: string[] } = await (await page.request.get('/data/names.json')).json();
    const { width, height } = page.viewportSize()!;

    let end = 0;
    for (const scene of scenes) {
      const { title: _, text, button } = home.pages[scene];
      const sentence = new RegExp(`^\\s*${escaped(text).replace('\\{count\\}', written(language, names.id.length))}\\s*$`);
      const parts = [
        title(page, language, scene),
        sceneOf(page, language, scene).getByText(sentence),
        sceneOf(page, language, scene).getByText(button).first(),
        pictureOf(page, language, scene),
      ];
      const boxes: Box[] = [];
      for (const part of parts) {
        await expect(part, scene).toBeVisible();
        boxes.push(await boxOf(part));
      }

      for (const [index, box] of boxes.entries()) {
        expect(box.x, scene).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, scene).toBeLessThanOrEqual(width);
        expect(box.y, `${scene} starts below the page before it`).toBeGreaterThanOrEqual(end - 1);
        for (const other of boxes.slice(index + 1)) expect(apart(box, other), `the parts of ${scene} lie apart`).toBe(true);
      }
      const start = Math.min(...boxes.map((box) => box.y));
      expect(start - end, `no empty window before ${scene}`).toBeLessThan(height);
      end = Math.max(...boxes.map((box) => box.y + box.height));

      const [titleSize, sentenceSize] = await Promise.all(
        parts.slice(0, 2).map((part) => part!.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))),
      );
      expect(titleSize, `title of ${scene}`).toBeGreaterThanOrEqual(32);
      expect(sentenceSize, `sentence of ${scene}`).toBeGreaterThanOrEqual(16);

      const picture = boxes.at(-1)!;
      expect(picture.width, scene).toBeGreaterThan(Math.min(width * 0.5, 600));
      expect(picture.width / picture.height, `${scene} keeps the shape of its picture`).toBeCloseTo(1000 / 604.7, 1);
    }

    for (const text of [home.upcoming.languages, home.upcoming.timeline, home.upcoming.fair]) {
      const entry = page.getByRole('main').getByRole('listitem').filter({ hasText: text });
      await expect(entry).toBeVisible();
      expect((await boxOf(entry)).y, text).toBeGreaterThanOrEqual(end - 1);
    }
    await expect(page.getByRole('main').getByRole('heading', { name: home.upcoming.title, exact: true })).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

  test(`the first page shows at once in ${language}`, async ({ page }) => {
    await openPlain(page, language);

    await expect(page.getByRole('heading', { level: 1, name: 'histoire.vda.it', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(title(page, language, 'names')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('link', { name: home.pages.names.button })).toBeInViewport({ ratio: 1 });
    await expect(pictureOf(page, language, 'names')).toBeInViewport({ ratio: 0.4 });
    await expect(pictureOf(page, language, 'names')).toHaveAccessibleName(home.valley);

    const languageSwitch = await boxOf(page.getByRole('navigation', { name: frame.languageSwitch, exact: true }));
    expect(apart(await boxOf(title(page, language, 'names')), languageSwitch)).toBe(true);
  });

  test(`only names and origins opens in ${language}`, async ({ page }) => {
    await openPlain(page, language);

    // Links to a place on this page are no pages.
    const link = page.getByRole('main').locator('a[href]:not([href^="#"])');
    await expect(link).toHaveCount(1);
    await expect(sceneOf(page, language, 'names').getByRole('button')).toHaveCount(0);
    // The test may end while the files of the next page are still on their way through the route.
    await page.unrouteAll({ behavior: 'wait' });
    await sceneOf(page, language, 'names').getByRole('link', { name: home.pages.names.button }).click();
    await expect(page).toHaveURL(`/${language}/noms-et-origines/`);
  });

  test(`seven buttons say that their page is in preparation in ${language}`, async ({ page }) => {
    await openPlain(page, language);
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(unbuilt.length);

    for (const scene of unbuilt) {
      const button = deadButton(page, language, scene);
      await expect(button, scene).toHaveAttribute('aria-disabled', 'true');
      // Who steers the computer by voice says what stands on the button.
      for (const part of [home.pages[scene].title, home.inPreparation, home.pages[scene].button]) {
        await expect(button, scene).toHaveAccessibleName(new RegExp(escaped(part), 'i'));
      }

      // Large enough to be read, unlike a text for screen readers only.
      const sizes = await sceneOf(page, language, scene)
        .getByText(home.inPreparation)
        .evaluateAll((notes) => notes.map((note) => Math.min(note.getBoundingClientRect().width / 4, note.getBoundingClientRect().height)));
      expect(Math.max(0, ...sizes), `${scene} shows it too`).toBeGreaterThan(12);
    }
  });

  test(`the names on the pictures lie at their places in ${language}`, async ({ page }) => {
    await openPlain(page, language);
    await loadPictures(page, language);
    const { towns, summits, legends, road, castles } = drawn;
    const isSmall = page.viewportSize()!.width < 900;
    const names = home.drawing;
    // These have no room on a small screen.
    const onlyLarge = ['Valtournenche', 'Gressoney-Saint-Jean', 'Bard', 'Valgrisenche', 'Bionaz', names.napoleonsFountain];

    const expected: Partial<Record<Scene, [name: string, at: number[], height?: number][]>> = {
      names: Object.entries(towns).map(([town, at]) => [town === 'Aosta' ? names.aosta : town, at]),
      time: [['Becca di Nona', summits['Becca di Nona'].at]],
      fourThousanders: [
        [names.montBlanc, summits['Monte Bianco'].at, summits['Monte Bianco'].height],
        [names.matterhorn, summits.Cervino.at, summits.Cervino.height],
        [names.granParadiso, summits['Gran Paradiso'].at, summits['Gran Paradiso'].height],
        ['Lyskamm', summits['Lyskamm orientale'].at, summits['Lyskamm orientale'].height],
      ],
      legends: [
        ['Gargantua', legends['La Couta de Gargantua']],
        [names.napoleonsFountain, legends['La fontana di Napoleone']],
        [names.birthOfMatterhorn, legends['La nascita del Cervino']],
        [names.devilsBridge, legends['Il ponte del diavolo']],
      ],
      road: [
        ['Pont-Saint-Martin', road[0]!.start],
        [names.aosta, road[1]!.start],
        [names.greatStBernard, road[1]!.end],
      ],
      castles: (['Bard', 'Verrès', 'Fénis', 'Saint-Pierre'] as const).map((castle) => [castle, castles[castle]]),
    };

    for (const scene of scenes) {
      const labels = await labelsOf(page, language, scene);
      const picture = await boxOf(pictureOf(page, language, scene));
      for (const [name, [x, y], height] of expected[scene] ?? []) {
        // Bard is a town in one scene, and a castle that has room everywhere in another.
        if (isSmall && scene !== 'castles' && onlyLarge.includes(name)) continue;
        const text = height ? new RegExp(`^${escaped(name)} ${written(language, height)} m$`) : new RegExp(`^${escaped(name)}$`);
        const label = labels.find((label) => text.test(label.text));
        expect(label, `${text} in ${scene}`).toBeDefined();
        const at: Point = [picture.x + (x! / 1000) * picture.width, picture.y + (y! / 604.7) * picture.height];
        expect(distance(at, label!.box), `${name} in ${scene} is beside its place`).toBeLessThan(25);
      }
    }
    await expectWholeLabels(page, language);
    // The map without names gives nothing away.
    const blank = await labelsOf(page, language, 'blankMap');
    expect(blank.filter(({ text }) => /\p{L}/u.test(text))).toEqual([]);
  });

  test(`no name on a picture is cut off on a tablet in ${language}`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openPlain(page, language);
    await loadPictures(page, language);
    await expectWholeLabels(page, language);
  });

  test(`every text stands out from what lies under it in ${language}`, async ({ page }) => {
    await openPlain(page, language);
    await loadPictures(page, language);

    const found = await page.getByRole('main').evaluate((main) => {
      const all = [];
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement!;
        if (!/\p{L}|\d/u.test(node.textContent!) || !parent.checkVisibility({ visibilityProperty: true })) continue;
        // Texts for screen readers only are squeezed into a pixel.
        const ownBox = parent.getBoundingClientRect();
        if (ownBox.width <= 2 || ownBox.height <= 2) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const { fontSize, fontWeight } = getComputedStyle(parent);
        const size = parent instanceof SVGElement ? 0 : parseFloat(fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700);
        all.push({
          text: node.textContent!.trim(),
          least: large || parent.closest('[aria-disabled="true"]') ? 3 : 4.5,
          boxes: [...range.getClientRects()].map(({ x, y, width, height }) => ({ x: x + scrollX, y: y + scrollY, width, height })),
        });
      }
      return all;
    });
    // Eight times a title, a sentence and a button, and the three entries at the end.
    expect(found.length).toBeGreaterThanOrEqual(27);

    const [whole, bare] = await lookWithout(
      page,
      await boxOf(page.getByRole('main')),
      'main * { -webkit-text-fill-color: transparent !important } main svg :is(text, tspan) { fill: transparent !important }',
    );

    const faults = found.flatMap(({ text, least, boxes }) => {
      const pixels = boxes.flatMap((box) => {
        const inside: [Colour, Colour][] = [];
        for (let y = Math.ceil(box.y); y < box.y + box.height - 1; y++) {
          for (let x = Math.ceil(box.x); x < box.x + box.width - 1; x++) inside.push([whole(x, y), bare(x, y)]);
        }
        return inside;
      });
      let ink: Colour = [0, 0, 0];
      let strongest = 0;
      for (const [seen, under] of pixels) {
        const strength = contrast(seen, under);
        if (strength > strongest) [ink, strongest] = [seen, strength];
      }
      // Where the ground has the colour of the text, it counts as text that nobody can read.
      const inked = pixels.filter(([seen]) => difference(seen, ink) < 25);
      const lost = inked.filter(([, under]) => contrast(ink, under) < least).length / inked.length;
      return strongest >= least && lost < 0.1 ? [] : [`${text}: ${strongest.toFixed(1)}, ${Math.round(lost * 100)}% lost`];
    });
    expect(faults).toEqual([]);
  });
}

test('the mouse wheel scrolls the page', async ({ page }) => {
  await openPlain(page, 'it');
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
});

test('the dead buttons look dead and do nothing', async ({ page, context }) => {
  await openPlain(page, 'it');
  await loadPictures(page, 'it');
  const opened: Page[] = [];
  context.on('page', (other) => opened.push(other));
  // A page that loads again loses this.
  await page.evaluate(() => document.documentElement.setAttribute('data-same-page', ''));
  const state = () => page.evaluate(() => [location.href, scrollY, document.body.innerText]);

  const live = await sceneOf(page, 'it', 'names')
    .getByRole('link', { name: it.home.pages.names.button })
    .evaluate((link) => getComputedStyle(link).backgroundColor);

  for (const scene of unbuilt) {
    const button = deadButton(page, 'it', scene);
    await expect(button, scene).not.toHaveCSS('background-color', live);
    await button.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.mouse.move(0, 0);
    const { x, y, width, height } = (await button.boundingBox())!;
    const around = { x: x - 4, y: y - 4, width: width + 8, height: height + 8 };
    const shot = () => page.screenshot({ clip: around, animations: 'disabled' });

    const before = await state();
    const still = await shot();
    // Without `force`, Playwright waits until the button is enabled.
    await button.hover({ force: true });
    await expect(button, scene).not.toHaveCSS('cursor', 'pointer');
    expect((await shot()).equals(still), `${scene} looks the same under the mouse`).toBe(true);

    await button.click({ force: true });
    await button.press('Enter');
    await button.press('Space');
    expect(await state(), scene).toEqual(before);
  }

  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveAttribute('data-same-page');
  await expect(page).toHaveURL('/it/');
  expect(opened).toEqual([]);
});

test('Tab stops at the link and then at every button', async ({ page, browserName }) => {
  await openPlain(page, 'it');
  const key = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
  const link = sceneOf(page, 'it', 'names').getByRole('link', { name: it.home.pages.names.button });
  const stops = [link, ...unbuilt.map((scene) => deadButton(page, 'it', scene))];
  for (const stop of stops) await expect(stop).toHaveCount(1);

  let next = 0;
  for (let presses = 0; presses < 50 && next < stops.length; presses++) {
    await page.keyboard.press(key);
    const reached = await Promise.all(stops.map((stop) => stop.evaluate((element) => element === document.activeElement)));
    if (reached.some(Boolean)) expect(reached.indexOf(true)).toBe(next++);
  }
  expect(next).toBe(stops.length);

  // The dots and the hint, links too, belong to pages that change in one place.
  await page.keyboard.press(key);
  await expect(page.getByRole('contentinfo').getByRole('link', { name: it.frame.credits })).toBeFocused();
});

test('the focus ring stands out on every page', async ({ page }) => {
  await openPlain(page, 'it');
  await loadPictures(page, 'it');
  // Browsers draw the ring only for who uses the keyboard.
  await page.keyboard.press('Tab');

  for (const scene of scenes) {
    const target = sceneOf(page, 'it', scene).locator('a[href], button');
    await expect(target, scene).toHaveCount(1);
    await target.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const { x, y, width, height } = await boxOf(target);
    const reach = 8;
    const around = { x: x - reach, y: y - reach, width: width + 2 * reach, height: height + 2 * reach };

    const without = await look(page, around);
    await target.focus();
    const focused = await look(page, around);
    await target.blur();

    // Straight out from the middle of each side, where round corners do not count.
    const sides: Record<string, (out: number) => Point> = {
      above: (out) => [x + width / 2, y - out],
      below: (out) => [x + width / 2, y + height + out],
      left: (out) => [x - out, y + height / 2],
      right: (out) => [x + width + out, y + height / 2],
    };
    for (const [side, point] of Object.entries(sides)) {
      const strengths = Array.from({ length: reach - 1 }, (_, index) => {
        const at = point(index + 0.5);
        return contrast(focused(...at), without(...at));
      });
      expect(Math.max(...strengths), `ring ${side} the button of ${scene}`).toBeGreaterThanOrEqual(3);
    }
  }
});

test('each page has its own light', async ({ page }) => {
  await openPlain(page, 'it');
  await loadPictures(page, 'it');

  const lights = ['day', 'morning', 'noon', 'evening', 'summits', 'clouds-low', 'clouds-high', 'night'];
  const originals = lights.map((light) =>
    readFileSync(new URL(`../../src/pictures/${light}-1000.webp`, import.meta.url), 'base64'),
  );
  const expected: Record<Scene, string[]> = {
    names: ['day'],
    time: ['morning', 'noon', 'evening'],
    blankMap: ['day'],
    fourThousanders: ['summits'],
    seaOfClouds: ['clouds-low', 'clouds-high'],
    legends: ['night'],
    road: ['day'],
    castles: ['day'],
  };

  const colours: Partial<Record<Scene, Colour>> = { seaOfClouds: [230, 236, 241], legends: [22, 27, 37] };
  await page.addStyleTag({ content: withoutDrawing });

  for (const scene of scenes) {
    const colour = colours[scene] ?? [245, 245, 247];
    const { x, y, width, height } = await boxOf(pictureOf(page, 'it', scene));
    const margin = 5;
    const clip = {
      x: Math.floor(x) - margin,
      y: Math.floor(y) - margin,
      width: Math.ceil(width) + 2 * margin,
      height: Math.ceil(height) + 2 * margin,
    };
    const shot = await page.screenshot({ clip, fullPage: true, animations: 'disabled' });
    const { differences, edge } = await page.evaluate(
      async ({ shot, part, originals, colour, margin }) => {
        const read = async (address: string) => {
          const image = await createImageBitmap(await (await fetch(address)).blob());
          const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          // The pictures are transparent around the valley.
          context.fillStyle = `rgb(${colour.join()})`;
          context.fillRect(0, 0, image.width, image.height);
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        };
        /** The mean colours of 50 x 30 fields, the same for every size of the picture. */
        const fields = ({ data, width: full, height }: ImageData, [left, top, wide, high]: number[] = [0, 0, full, height]) => {
          const sums = new Float64Array(50 * 30 * 3);
          const counts = new Float64Array(50 * 30);
          for (let y = Math.ceil(top!); y < top! + high! - 1; y++) {
            for (let x = Math.ceil(left!); x < left! + wide! - 1; x++) {
              const field = Math.floor(((y + 0.5 - top!) / high!) * 30) * 50 + Math.floor(((x + 0.5 - left!) / wide!) * 50);
              counts[field]!++;
              for (let channel = 0; channel < 3; channel++) sums[field * 3 + channel]! += data[(y * full + x) * 4 + channel]!;
            }
          }
          return sums.map((sum, index) => sum / counts[Math.floor(index / 3)]!);
        };
        const screen = await read(shot);
        const seen = fields(screen, part);
        const differences = [];
        for (const original of originals) {
          const data = fields(await read(original));
          differences.push(data.reduce((sum, value, index) => sum + Math.abs(value - seen[index]!), 0) / data.length);
        }

        const at = (x: number, y: number) => [...screen.data.slice((y * screen.width + x) * 4).slice(0, 3)];
        // The corner of the picture, and the page just outside it.
        return { differences, edge: [at(margin + 5, margin + 5), at(1, 1)] };
      },
      {
        shot: `data:image/png;base64,${shot.toString('base64')}`,
        part: [x - clip.x, y - clip.y, width, height],
        originals: originals.map((original) => `data:image/webp;base64,${original}`),
        colour,
        margin,
      },
    );

    const least = Math.min(...differences);
    expect(expected[scene], scene).toContain(lights[differences.indexOf(least)]);
    expect(least, `${scene} is the picture as it was drawn`).toBeLessThan(2.5);
    for (const pixel of edge) expect(difference(pixel as Colour, colour), `${scene} has the colour of its page`).toBeLessThan(3);
  }
});

test('pictures are sharp on every screen, and no larger than needed', async ({ page }) => {
  // The last one stands for all screens that show more than 1,000 pixels of a picture, such as a Mac's.
  for (const size of [page.viewportSize()!, { width: 2000, height: 1300 }]) {
    await page.setViewportSize(size);
    await openPlain(page, 'it');
    await loadPictures(page, 'it');

    for (const scene of scenes) {
      const { width, shown } = await pictureOf(page, 'it', scene).evaluate(async (img: HTMLImageElement) => ({
        // `naturalWidth` is what the page says about the file, not the file's own width.
        width: (await createImageBitmap(await (await fetch(img.currentSrc)).blob())).width,
        shown: img.getBoundingClientRect().width * devicePixelRatio,
      }));
      if (size.width === 2000) expect(shown, scene).toBeGreaterThan(1000);
      expect(width, `${scene} at ${size.width}`).toBe(shown > 1000 ? 1700 : 1000);
    }
  }
});

test('pictures load only when needed, and as AVIF', async ({ page }) => {
  const asked: { url: string; type: string }[] = [];
  page.on('response', (response) => {
    const type = response.headers()['content-type'] ?? '';
    if (type.startsWith('image/')) asked.push({ url: response.url(), type });
  });
  const source = (scene: Scene) => pictureOf(page, 'it', scene).evaluate((img: HTMLImageElement) => img.currentSrc);

  // Browsers load a picture up to 2,500 pixels before it comes on the screen.
  const farApart = '<style>main :is(h1, h2, h3) { margin-bottom: 4000px !important }</style>';
  await openPlain(page, 'it', (body) => body.replace('</head>', `${farApart}</head>`));
  await page.waitForLoadState('networkidle');
  expect([...new Set(asked.map(({ url }) => url))]).toEqual([await source('names')]);

  await loadPictures(page, 'it');
  expect(asked.map(({ url }) => url)).toContain(await source('legends'));
  expect([...new Set(asked.map(({ type }) => type))]).toEqual(['image/avif']);
});

test('a browser that cannot read AVIF gets WebP', async ({ page }) => {
  const types = new Set<string | undefined>();
  page.on('response', (response) => {
    if (response.request().resourceType() === 'image') types.add(response.headers()['content-type']);
  });
  await openPlain(page, 'it', (body) => body.replaceAll('image/avif', 'image/unknown'));
  await loadPictures(page, 'it');

  expect([...types]).toEqual(['image/webp']);
});

test('each page has its drawing, at its place on the picture', async ({ page }) => {
  await openPlain(page, 'it');
  await loadPictures(page, 'it');
  const all = (scene: Scene) => drawingOf(page, 'it', scene);
  // The castles cover the short ones on a small screen.
  const sightlines = drawn.sightlines
    .filter(([x0, y0, x1, y1]) => Math.hypot(x1! - x0!, y1! - y0!) > 50)
    .flatMap(([x0, y0, x1, y1]) =>
      [0.3, 0.5, 0.7].map((part): Point => [x0! + (x1! - x0!) * part, y0! + (y1! - y0!) * part]),
    );

  const names = await all('names');
  // Some dots and bits of the river lie under the names of the towns.
  expect(names.share(pointsOf(drawn.names)), 'dots of the names').toBeGreaterThan(0.95);
  expect(names.share(pointsOf(drawn.river), { fits: isRed }), 'river').toBeGreaterThan(0.85);
  expect(names.count(isRed, { points: pointsOf(drawn.river) }), 'red beside the river').toBeLessThan(20);

  const time = await all('time');
  expect(time.share([drawn.summits['Becca di Nona'].at as Point], { fits: isRed }), 'Becca di Nona').toBe(1);
  expect(time.count(isRed), 'sun').toBeGreaterThan(400);

  const blankMap = await all('blankMap');
  for (const [valley, { visible }] of Object.entries(drawn.valleys)) {
    expect(blankMap.share(pointsOf(visible), { reach: 4 }), `border of ${valley}`).toBeGreaterThan(0.9);
  }
  const centers = Object.values(drawn.valleys).map(({ center }) => blankMap.place(center as Point));
  const marks = (await labelsOf(page, 'it', 'blankMap')).filter(({ text }) => text === '?');
  expect(marks.length, 'a valley to find').toBeGreaterThan(0);
  for (const { box } of marks) {
    const distances = centers.map((center) => distance(center, box));
    expect(Math.min(...distances), 'its place').toBeLessThan(10);
    const { center } = Object.values(drawn.valleys)[distances.indexOf(Math.min(...distances))]!;
    // The red lets the ground shine through.
    const isReddish = ([red, green, blue]: Colour) => red - Math.max(green, blue) > 30;
    expect(blankMap.share([center as Point], { reach: 12, fits: isReddish }), 'its valley is red').toBe(1);
  }

  const fourThousanders = await all('fourThousanders');
  const summits = Object.values(drawn.summits).filter(({ height }) => height > 4000).map(({ at }) => at as Point);
  expect(fourThousanders.share(summits, { fits: isRed }), 'summits').toBe(1);

  const legends = await all('legends');
  const isLight = (colour: Colour) => Math.min(...colour) > 200;
  expect(legends.share(Object.values(drawn.legends) as Point[], { fits: isLight }), 'legends').toBe(1);

  const road = await all('road');
  expect(road.share(drawn.road.flatMap(({ visible }) => pointsOf(visible)), { fits: isRed }), 'road').toBeGreaterThan(0.95);
  expect(road.share(drawn.road.flatMap(({ start, end }) => [start, end] as Point[]), { fits: isRed }), 'ends of the road').toBe(1);

  const castles = await all('castles');
  const isDark = (colour: Colour) => Math.max(...colour) < 100;
  expect(castles.share(Object.values(drawn.castles) as Point[], { fits: isDark }), 'castles').toBe(1);
  expect(castles.share(sightlines, { fits: isRed }), 'lines of sight').toBeGreaterThan(0.7);
  expect(castles.share(pointsOf(drawn.river)), 'river between the castles').toBeGreaterThan(0.9);

  // Enough for lines, points and names, not for a shape that hides the valley.
  const drawings = { names, time, blankMap, fourThousanders, legends, road, castles };
  for (const [scene, drawing] of Object.entries(drawings)) {
    expect(drawing.cover(), `${scene} leaves its picture free`).toBeLessThan(0.12);
  }
});
