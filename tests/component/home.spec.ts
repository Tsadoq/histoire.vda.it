import { expect, test, type Locator, type Page } from '@playwright/test';
import { languages, type Language } from '../../src/languages';
import drawn from '../../src/pictures/lines.json' with { type: 'json' };
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

const texts = { it, fr, en };
type Scene = keyof typeof it.home.pages;
const scenes = Object.keys(it.home.pages) as Scene[];
/** The scenes with a page, and its address. */
const built: Partial<Record<Scene, string>> = {
  names: '/it/noms-et-origines/',
  time: '/it/heure-sur-les-montagnes/',
  seaOfClouds: '/it/mer-de-nuages/',
};
const unbuilt = scenes.filter((scene) => !(scene in built));

const separator = { it: '\\.', fr: '\\s', en: ',' };
/** Fits 2365 as `2.365`, `2 365` or `2,365`. */
const written = (language: Language, value: number) =>
  `${Math.floor(value / 1000)}${separator[language]}${String(value % 1000).padStart(3, '0')}`;
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Opens the home page as a browser without scroll animations shows it: such a browser skips these properties. */
async function openPlain(page: Page, language: Language) {
  await page.route('**/*', async (route) => {
    if (!['document', 'stylesheet'].includes(route.request().resourceType())) return route.fallback();
    const response = await route.fetch();
    const body = (await response.text()).replace(/(?<![\w-])(animation-(timeline|range)|(scroll|view)-timeline)/g, 'unknown-$1');
    await route.fulfill({ response, body });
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

const { frame, home } = it;

test('the eight pages stand one below the other, and the first shows at once', { tag: '@phone' }, async ({ page }) => {
  await openPlain(page, 'it');
  await expect(page.getByRole('heading', { level: 1, name: 'histoire.vda.it', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(title(page, 'it', 'names')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('link', { name: home.pages.names.button })).toBeInViewport({ ratio: 1 });
  await expect(pictureOf(page, 'it', 'names')).toBeInViewport({ ratio: 0.4 });
  await expect(pictureOf(page, 'it', 'names')).toHaveAccessibleName(home.valley);

  const languageSwitch = await boxOf(page.getByRole('navigation', { name: frame.languageSwitch, exact: true }));
  expect(apart(await boxOf(title(page, 'it', 'names')), languageSwitch)).toBe(true);

  await loadPictures(page, 'it');
  const names: { id: string[] } = await (await page.request.get('/data/names.json')).json();
  const { width, height } = page.viewportSize()!;

  let end = 0;
  for (const scene of scenes) {
    const { title: _, text, button } = home.pages[scene];
    const sentence = new RegExp(`^\\s*${escaped(text).replace('\\{count\\}', written('it', names.id.length))}\\s*$`);
    const parts = [
      title(page, 'it', scene),
      sceneOf(page, 'it', scene).getByText(sentence),
      sceneOf(page, 'it', scene).getByText(button).first(),
      pictureOf(page, 'it', scene),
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

test('three pages open, and five buttons look dead, do nothing and say that their page is in preparation', async ({ page }) => {
  await openPlain(page, 'it');

  // Links to a place on this page are no pages.
  const links = page.getByRole('main').locator('a[href]:not([href^="#"])');
  await expect(links).toHaveCount(Object.keys(built).length);
  for (const [scene, address] of Object.entries(built) as [Scene, string][]) {
    const link = sceneOf(page, 'it', scene).getByRole('link', { name: home.pages[scene].button, exact: true });
    await expect(link, scene).toHaveAttribute('href', address);
    await expect(deadButton(page, 'it', scene), scene).toHaveCount(0);
    await expect(sceneOf(page, 'it', scene).getByText(home.inPreparation), scene).toHaveCount(0);
  }
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(unbuilt.length);

  const live = await sceneOf(page, 'it', 'names')
    .getByRole('link', { name: home.pages.names.button })
    .evaluate((link) => getComputedStyle(link).backgroundColor);
  for (const scene of unbuilt) {
    const button = deadButton(page, 'it', scene);
    await expect(button, scene).not.toHaveCSS('background-color', live);
    await expect(button, scene).toHaveAttribute('aria-disabled', 'true');
    // Who steers the computer by voice says what stands on the button.
    for (const part of [home.pages[scene].title, home.inPreparation, home.pages[scene].button]) {
      await expect(button, scene).toHaveAccessibleName(new RegExp(escaped(part), 'i'));
    }

    // Large enough to be read, unlike a text for screen readers only.
    const sizes = await sceneOf(page, 'it', scene)
      .getByText(home.inPreparation)
      .evaluateAll((notes) => notes.map((note) => Math.min(note.getBoundingClientRect().width / 4, note.getBoundingClientRect().height)));
    expect(Math.max(0, ...sizes), `${scene} shows it too`).toBeGreaterThan(12);

    // Without `force`, Playwright waits until the button is enabled.
    await button.click({ force: true });
  }
  await expect(page).toHaveURL('/it/');

  // The test may end while the files of the next page are still on their way through the route.
  await page.unrouteAll({ behavior: 'wait' });
  await sceneOf(page, 'it', 'names').getByRole('link', { name: home.pages.names.button }).click();
  await expect(page).toHaveURL('/it/noms-et-origines/');
});

test('the names on the pictures lie at their places', async ({ page }) => {
  await openPlain(page, 'it');
  await loadPictures(page, 'it');
  const { towns, summits, legends, road, castles } = drawn;
  const names = home.drawing;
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
    const labels = await labelsOf(page, 'it', scene);
    const picture = await boxOf(pictureOf(page, 'it', scene));
    for (const [name, [x, y], height] of expected[scene] ?? []) {
      const text = height ? new RegExp(`^${escaped(name)} ${written('it', height)} m$`) : new RegExp(`^${escaped(name)}$`);
      const label = labels.find((label) => text.test(label.text));
      expect(label, `${text} in ${scene}`).toBeDefined();
      const at: Point = [picture.x + (x! / 1000) * picture.width, picture.y + (y! / 604.7) * picture.height];
      expect(distance(at, label!.box), `${name} in ${scene} is beside its place`).toBeLessThan(25);
    }
  }
  // The map without names gives nothing away.
  const blank = await labelsOf(page, 'it', 'blankMap');
  expect(blank.filter(({ text }) => /\p{L}/u.test(text))).toEqual([]);
});

test('no name on a picture is cut off or lies over another, in any language', { tag: '@phone' }, async ({ page }) => {
  test.slow();
  for (const language of languages) {
    await openPlain(page, language);
    await loadPictures(page, language);
    await expectWholeLabels(page, language);
  }
});

test('every text stands out from what lies under it', async ({ page }) => {
  await openPlain(page, 'it');
  await loadPictures(page, 'it');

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

