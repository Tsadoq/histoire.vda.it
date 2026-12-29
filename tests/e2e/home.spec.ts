import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { languages, type Language } from '../../src/languages';
import drawn from '../../src/pictures/lines.json' with { type: 'json' };
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

type Scene = keyof typeof it.home.pages;
const scenes = Object.keys(it.home.pages) as Scene[];
const pages: Record<string, typeof it.home.pages> = { it: it.home.pages, fr: fr.home.pages, en: en.home.pages };

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A part of a scene as it is in the window at one scroll position. */
interface Part {
  box: Box;
  opacity: number;
  /** How much of it is inside the window and not cut off by a box around it. */
  share: number;
}

interface SceneState {
  title: Part;
  text: Part;
  button: Part;
  /** The title is wider than the column of the words. */
  isTitleTooWide: boolean;
  /** A click in the middle of the button reaches the button. */
  isButtonOnTop: boolean;
  pictures: (Part & { source: string; isLoaded: boolean })[];
  drawing: Part;
  labels: (Part & { text: string })[];
}

interface Moment {
  y: number;
  /** How far the page can be moved sideways. */
  sideways: number;
  scenes: Record<Scene, SceneState>;
}

const shown = ({ opacity, share }: Part) => opacity * share;

async function open(page: Page, language: Language = 'it') {
  await page.goto(`/${language}/`);
  await page.evaluate(() => document.fonts.ready);
}

/** Scrolls to each of `positions`, or stays where the page is, and tells what is in the window there. */
function watch(page: Page, positions?: number[]): Promise<Moment[]> {
  return page.evaluate(
    async ({ pages, positions }) => {
      const frame = () => new Promise(requestAnimationFrame);
      const partOf = (element: Element) => {
        const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
        let opacity = element.checkVisibility({ visibilityProperty: true }) ? 1 : 0;
        const inside = { left: Math.max(left, 0), top: Math.max(top, 0), right: Math.min(right, innerWidth), bottom: Math.min(bottom, innerHeight) };
        for (let at: Element | null = element; at; at = at.parentElement) {
          const style = getComputedStyle(at);
          opacity *= Number(style.opacity);
          if (at === element || at === document.body || at === document.documentElement || style.overflowX === 'visible') continue;
          const clip = at.getBoundingClientRect();
          inside.left = Math.max(inside.left, clip.left);
          inside.top = Math.max(inside.top, clip.top);
          inside.right = Math.min(inside.right, clip.right);
          inside.bottom = Math.min(inside.bottom, clip.bottom);
        }
        const area = Math.max(0, inside.right - inside.left) * Math.max(0, inside.bottom - inside.top);
        return { box: { x: left, y: top, width, height }, opacity, share: area ? area / (width * height) : 0 };
      };

      const headings = [...document.querySelectorAll('main h2')];
      const parts = Object.entries(pages[document.documentElement.lang]!).map(([scene, { title }]) => {
        const heading = headings.find((heading) => heading.textContent!.trim() === title)!;
        let whole = heading.parentElement!;
        while (!whole.querySelector('img')) whole = whole.parentElement!;
        return {
          scene,
          heading,
          text: whole.querySelector('p')!,
          button: whole.querySelector('a[href], button')!,
          pictures: [...whole.querySelectorAll('img')],
          drawing: whole.querySelector('svg')!,
          labels: [...whole.querySelectorAll('svg text')],
        };
      });

      const moments = [];
      for (const position of positions ?? [scrollY]) {
        scrollTo({ top: position, behavior: 'instant' });
        await frame();
        await frame();
        const states = parts.map(({ scene, heading, text, button, pictures, drawing, labels }) => {
          const { x, y, width, height } = button.getBoundingClientRect();
          return [
            scene,
            {
              title: partOf(heading),
              text: partOf(text),
              button: partOf(button),
              isTitleTooWide: heading.scrollWidth > heading.clientWidth + 1,
              isButtonOnTop: button.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
              pictures: pictures.map((img) => ({ ...partOf(img), source: img.currentSrc, isLoaded: img.complete && img.naturalWidth > 0 })),
              drawing: partOf(drawing),
              labels: labels.map((label) => ({ ...partOf(label), text: label.textContent!.replace(/\s+/g, ' ').trim() })),
            },
          ];
        });
        moments.push({
          y: scrollY,
          sideways: document.documentElement.scrollWidth - innerWidth,
          scenes: Object.fromEntries(states),
        });
      }
      return moments;
    },
    { pages, positions },
  );
}

const apart = (a: Box, b: Box) =>
  a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;

const between = (from: number, to: number, count: number) =>
  Array.from({ length: count }, (_, index) => from + ((to - from) * index) / (count - 1));

/** The last scroll position before the part below the scenes comes into the window. */
const endOfScenes = (page: Page) =>
  page
    .locator('main section')
    .last()
    .evaluate((section) => section.getBoundingClientRect().top + scrollY - innerHeight);

/** Whether the words of `scene` are the only ones in the window. */
const isAlone = (moment: Moment, scene: Scene) =>
  scenes.every((other) => {
    const words = shown(moment.scenes[other].title);
    return other === scene ? words > 0.99 : words < 0.01;
  });

/** From where to where each scene has the window for itself. */
async function staysOf(page: Page) {
  const moments = await watch(page, between(0, await endOfScenes(page), 100));
  const stays = scenes.map((scene) => {
    const alone = moments.filter((moment) => isAlone(moment, scene)).map(({ y }) => y);
    return [scene, { first: alone[0]!, last: alone.at(-1)!, middle: (alone[0]! + alone.at(-1)!) / 2, count: alone.length }] as const;
  });
  expect(stays.filter(([, { count }]) => count < 2).map(([scene]) => scene), 'scenes that never have the window for themselves').toEqual([]);
  const order = stays.flatMap(([, { first, last }]) => [first, last]);
  expect(order, 'the scenes follow one another').toEqual(order.toSorted((a, b) => a - b));
  return Object.fromEntries(stays) as Record<Scene, (typeof stays)[number][1]>;
}

type Colour = [red: number, green: number, blue: number];
interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and opacity of each pixel. */
  data: Buffer;
}

async function decode(page: Page, type: string, base64: string): Promise<Pixels> {
  const { width, height, encoded } = await page.evaluate(async (address) => {
    const image = await createImageBitmap(await (await fetch(address)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let text = '';
    for (let start = 0; start < data.length; start += 32768) text += String.fromCharCode(...data.subarray(start, start + 32768));
    return { width: image.width, height: image.height, encoded: btoa(text) };
  }, `data:${type};base64,${base64}`);
  return { width, height, data: Buffer.from(encoded, 'base64') };
}

const look = async (page: Page) => decode(page, 'image/png', (await page.screenshot()).toString('base64'));

/** What the visitor sees without the words and the drawings. */
async function lookBare(page: Page) {
  const style = await page.addStyleTag({
    content: 'main :is(h1, h2, p, a, button, svg), main :is(a, button, svg) * { visibility: hidden !important }',
  });
  const bare = await look(page);
  await style.evaluate((element) => (element as HTMLStyleElement).remove());
  return bare;
}

const colourAt = ({ data, width }: Pixels, x: number, y: number): Colour => {
  const at = (Math.floor(y) * width + Math.floor(x)) * 4;
  return [data[at]!, data[at + 1]!, data[at + 2]!];
};

const difference = (a: Colour, b: Colour) => Math.max(...a.map((value, channel) => Math.abs(value - b[channel]!)));
const isRed = ([red, green, blue]: Colour) => red - Math.max(green, blue) > 60;

function contrast(a: Colour, b: Colour) {
  const [dark, light] = [a, b]
    .map((colour) => {
      const [red, green, blue] = colour.map((value) => (value <= 10.31475 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    })
    .sort((one, other) => one - other);
  return (light! + 0.05) / (dark! + 0.05);
}

/** The places of all whole pixels in the part of `box` that is in the window. */
function* placesIn({ x, y, width, height }: Box, window: Pixels) {
  for (let row = Math.max(0, Math.ceil(y)); row < Math.min(window.height, y + height - 1); row++) {
    for (let column = Math.max(0, Math.ceil(x)); column < Math.min(window.width, x + width - 1); column++) yield [column, row] as const;
  }
}

/** The mean colours of 50 x 30 fields, the same for every size of the picture, with `ground` where it is transparent. */
function fieldsOf(pixels: Pixels, box: Box, ground: Colour) {
  const sums = new Float64Array(50 * 30 * 3);
  const counts = new Float64Array(50 * 30);
  for (const [x, y] of placesIn(box, pixels)) {
    const field = Math.floor(((y + 0.5 - box.y) / box.height) * 30) * 50 + Math.floor(((x + 0.5 - box.x) / box.width) * 50);
    const opacity = pixels.data[(y * pixels.width + x) * 4 + 3]! / 255;
    counts[field]!++;
    colourAt(pixels, x, y).forEach((value, channel) => {
      sums[field * 3 + channel]! += value * opacity + ground[channel]! * (1 - opacity);
    });
  }
  return sums.map((sum, index) => sum / counts[Math.floor(index / 3)]!);
}

const grey: Colour = [245, 245, 247];
const colours: Partial<Record<Scene, Colour>> = { seaOfClouds: [230, 236, 241], legends: [22, 27, 37] };

/** The kinds of light that follow one another while the scene has the window. */
const lights: Record<Scene, string[]> = {
  names: ['day'],
  time: ['morning', 'noon', 'evening'],
  blankMap: ['day'],
  fourThousanders: ['summits'],
  seaOfClouds: ['clouds-low', 'clouds-high'],
  legends: ['night'],
  road: ['day'],
  castles: ['day'],
};

test('each of the eight pages has the window for itself while the visitor scrolls', async ({ page }) => {
  test.slow();
  await open(page);
  await expect(page.getByRole('heading', { level: 1, name: 'histoire.vda.it', exact: true })).toBeInViewport({ ratio: 1 });
  // With `trial`, Playwright only looks whether the click would arrive.
  await page.getByRole('navigation', { name: it.frame.languageSwitch, exact: true }).getByRole('link').first().click({ trial: true, timeout: 5000 });
  await page.getByRole('link', { name: it.home.pages.names.button }).click({ trial: true, timeout: 5000 });

  const stays = await staysOf(page);
  expect(stays.castles.last, 'the last page stays until the next part of the page comes').toBeGreaterThan((await endOfScenes(page)) - 1);

  const originals: [light: string, picture: Pixels][] = [];
  for (const light of new Set(Object.values(lights).flat())) {
    const file = readFileSync(new URL(`../../src/pictures/${light}-1000.webp`, import.meta.url), 'base64');
    originals.push([light, await decode(page, 'image/webp', file)]);
  }
  const compared = new Map(
    [grey, ...Object.values(colours)].map((ground) => [
      ground,
      originals.map(([light, picture]) => ({
        light,
        original: fieldsOf(picture, { x: 0, y: 0, width: picture.width, height: picture.height }, ground),
      })),
    ]),
  );
  /** The original that is nearest to the picture in the window, on a page of the colour `ground`. */
  const nearestTo = (bare: Pixels, box: Box, ground: Colour) => {
    const fields = fieldsOf(bare, box, ground);
    return compared
      .get(ground)!
      .map(({ light, original }) => ({
        light,
        distance: original.reduce((sum, value, index) => sum + Math.abs(value - fields[index]!), 0) / original.length,
      }))
      .reduce((best, other) => (other.distance < best.distance ? other : best));
  };

  const places: Box[] = [];
  for (const scene of scenes) {
    const { first, middle, last } = stays[scene];
    const ground = colours[scene] ?? grey;

    const [moment] = await watch(page, [middle]);
    const { title, text, button, isButtonOnTop, pictures, drawing } = moment!.scenes[scene];
    for (const [name, part] of Object.entries({ title, text, button })) {
      expect(part.share, `${name} of ${scene} is whole`).toBeGreaterThan(0.99);
      expect(part.opacity, `${name} of ${scene} shows`).toBeGreaterThan(0.7);
    }
    expect(isButtonOnTop, `the button of ${scene} takes the click`).toBe(true);
    expect(drawing.opacity, `drawing of ${scene}`).toBeGreaterThan(0.99);
    for (const other of scenes.filter((other) => other !== scene)) {
      const { text, button, pictures, drawing } = moment!.scenes[other];
      const strongest = Math.max(...[text, button, drawing, ...pictures].map(shown));
      expect(strongest, `${other} is gone while ${scene} shows`).toBeLessThan(0.01);
    }
    const { box } = pictures.find((picture) => shown(picture) > 0.1)!;
    places.push(box);
    const siteName = (await page.getByRole('heading', { level: 1 }).boundingBox())!;

    // Browsers paint a picture some time after they have loaded it.
    await expect(async () => {
      const whole = await look(page);
      const bare = await lookBare(page);

      for (const part of [0.3, 0.45, 0.6, 0.75, 0.9]) {
        for (const x of [1, bare.width - 2]) {
          expect(difference(colourAt(bare, x, bare.height * part), ground), `${scene} has the colour of its page`).toBeLessThan(3);
        }
      }

      for (const [name, box] of [['title', title.box], ['name of the site', siteName]] as const) {
        let strongest = 1;
        for (const [x, y] of placesIn(box, whole)) strongest = Math.max(strongest, contrast(colourAt(whole, x, y), colourAt(bare, x, y)));
        expect(strongest, `${name} in ${scene} can be read`).toBeGreaterThan(4.5);
      }

      if (scene !== 'seaOfClouds') {
        const drawn = [...placesIn(box, whole)].filter(([x, y]) => difference(colourAt(whole, x, y), colourAt(bare, x, y)) > 25);
        expect(drawn.length, `${scene} has something drawn on its picture`).toBeGreaterThan(100);
      }

      if (lights[scene].length === 1) {
        const { light, distance } = nearestTo(bare, box, ground);
        expect(light, `picture of ${scene}`).toBe(lights[scene][0]);
        expect(distance, `${scene} shows the picture as it was drawn`).toBeLessThan(3);
      }
    }).toPass({ timeout: 20_000 });

    if (lights[scene].length > 1) {
      await expect(async () => {
        const seen: string[] = [];
        let pale = 0;
        const among = compared.get(ground)!.filter(({ light }) => lights[scene].includes(light));
        for (const y of between(first, last, 9)) {
          await watch(page, [y]);
          const bare = await lookBare(page);
          // How much lighter the valley is than in each of its lights: then the page behind shines through.
          const excess = fieldsOf(bare, box, ground).map((value, index) => Math.max(0, value - Math.max(...among.map(({ original }) => original[index]!))));
          pale = Math.max(pale, excess.reduce((sum, value) => sum + value, 0) / excess.length);
          const { light, distance } = nearestTo(bare, box, ground);
          // Halfway from one light to the next, the mixture is like none of them.
          if (distance < 7 && light !== seen.at(-1)) seen.push(light);
        }
        expect(seen, `light of ${scene}`).toEqual(lights[scene]);
        expect(pale, `the valley of ${scene} does not turn pale`).toBeLessThan(0.8);
      }).toPass({ timeout: 40_000 });
    }
  }

  // From the second scene on, one model of the valley changes in its place.
  const [, second, ...later] = places;
  for (const [index, place] of later.entries()) {
    for (const side of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(place[side] - second![side]), `${side} of the valley in ${scenes[index + 2]}`).toBeLessThan(1);
    }
  }

  // Both scenes have the same picture, so the change from one to the other cannot be seen.
  await watch(page, [(stays.road.last + stays.castles.first) / 2]);
  const { light, distance } = nearestTo(await lookBare(page), places.at(-1)!, grey);
  expect(light, 'valley between road and castles').toBe('day');
  expect(distance, 'the valley does not fade between road and castles').toBeLessThan(3);

  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  for (const text of [it.home.upcoming.languages, it.home.upcoming.timeline, it.home.upcoming.fair]) {
    await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: text })).toBeInViewport({ ratio: 1 });
  }
});

for (const language of languages) {
  test(`the valley is whole at every scroll position in ${language}`, async ({ page }) => {
    await open(page, language);
    const { width, height } = page.viewportSize()!;
    const small = [
      { width: 320, height: 568 },
      { width: 844, height: 390 },
      { width: 640, height: 360 },
      { width: 899, height: 520 },
      { width: 768, height: 610 },
    ];

    for (const size of [{ width, height }, ...(width < 900 ? small : [])]) {
      await page.setViewportSize(size);
      const moments = await watch(page, between(0, await endOfScenes(page), 60));
      expect(new Set(moments.map(({ y }) => y)).size).toBe(60);

      const faults = new Map<string, number[]>();
      for (const moment of moments) {
        const report = (fault: string) => faults.set(fault, [...(faults.get(fault) ?? []), Math.round(moment.y)]);
        if (moment.sideways > 0) report('the page moves sideways');
        for (const part of ['title', 'drawing'] as const) {
          const showing = scenes.filter((scene) => shown(moment.scenes[scene][part]) > 0.02);
          if (showing.length > 1) report(`${part} of ${showing.join(' and ')} together`);
        }
        let valley = 0;
        for (const scene of scenes) {
          const { title, text, button, pictures, drawing, labels, isTitleTooWide } = moment.scenes[scene];
          if (isTitleTooWide) report(`title of ${scene} wider than its column`);
          if (isAlone(moment, scene) && Math.min(text.share, button.share) < 0.99) report(`words of ${scene} cut`);
          for (const picture of pictures.filter(({ opacity, share }) => opacity > 0.02 && share > 0)) {
            valley += picture.opacity;
            if (picture.share < 0.998) report(`valley of ${scene} cut`);
            if (picture.box.width < size.width * 0.45) report(`valley of ${scene} small`);
            // The picture is transparent above the valley, except at the Matterhorn.
            const { y, height } = picture.box;
            const valleyBox = { ...picture.box, y: y + height * 0.05, height: height * 0.95 };
            if (isAlone(moment, scene) && [title, text, button].some(({ box }) => !apart(valleyBox, box))) report(`valley of ${scene} under its words`);
            const shifts = (['x', 'y', 'width', 'height'] as const).map((side) => Math.abs(picture.box[side] - drawing.box[side]));
            if (shown(drawing) > 0.02 && Math.max(...shifts) > 1.5) report(`valley of ${scene} beside its drawing`);
          }
          if (shown(drawing) < 0.3) continue;
          for (const label of labels) if (label.opacity > 0.3 && label.share < 0.99) report(`"${label.text}" of ${scene} cut`);
        }
        if (valley < 0.9) report('no whole valley');
      }
      for (const scene of scenes) if (!moments.some((moment) => isAlone(moment, scene))) faults.set(`${scene} never alone and whole`, [0]);
      const report = [...faults].map(([fault, at]) => `${fault} at ${at.length} positions from ${at[0]} to ${at.at(-1)}`);
      expect(report, `at ${size.width}x${size.height}`).toEqual([]);
    }
  });
}

interface Setting {
  where: string;
  width: number;
  height: number;
  media?: 'print';
  /** The size of the letters that the visitor sets in the browser, in pixels. */
  letters?: number;
}
const plainSettings: Setting[] = [
  { where: 'on a phone held sideways, too low for words and valley together', width: 568, height: 320 },
  { where: 'on paper', width: 390, height: 844, media: 'print' },
  { where: 'with letters too large for words and valley together', width: 390, height: 844, letters: 32 },
];

for (const { where, width, height, media, letters } of plainSettings) {
  test(`the eight pages stand one below the other ${where}`, async ({ page, browserName }) => {
    test.skip(page.viewportSize()!.width > 900, 'the window has a size of its own here');
    test.skip(letters !== undefined && browserName !== 'chromium', 'only in Chromium can a test change the size of the letters');
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ media });
    if (letters) await (await page.context().newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: letters } });
    await open(page);

    const [moment] = await watch(page, [0]);
    let end = 0;
    for (const scene of scenes) {
      const { title, text, button, pictures, drawing } = moment!.scenes[scene];
      const shownPictures = pictures.filter(({ opacity }) => opacity > 0);
      expect(shownPictures.length, `one picture of ${scene}`).toBe(1);
      for (const part of [title, text, button, shownPictures[0]!, drawing]) {
        expect(part.opacity, scene).toBeGreaterThan(0.7);
        expect(part.box.x, scene).toBeGreaterThanOrEqual(0);
        expect(part.box.x + part.box.width, scene).toBeLessThanOrEqual(width);
      }
      for (const { box } of [title, text, button, shownPictures[0]!]) {
        expect(box.y, `the parts of ${scene} follow one another`).toBeGreaterThanOrEqual(end - 1);
        end = box.y + box.height;
      }
    }
    expect(moment!.sideways).toBeLessThanOrEqual(0);
  });
}

test('a picture is asked for only when the visitor comes near its page', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'image') asked.push(request.url());
  });
  await open(page);
  await page.waitForLoadState('networkidle');
  const outside = (moment: Moment, among: readonly Scene[]) =>
    among.filter((scene) => moment.scenes[scene].pictures.every(({ share }) => share === 0));

  const [opening] = await watch(page);
  const first = opening!.scenes.names.pictures.find(({ isLoaded }) => isLoaded);
  expect(first, 'the first picture is there').toBeDefined();
  expect(asked).toEqual([first!.source]);
  const later = scenes.filter((scene) => scene !== 'names');
  expect(outside(opening!, later), 'outside the box at opening').toEqual(later);

  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  const end = await endOfScenes(page);
  let askedAtTime: string[] | undefined;
  let atTime: Moment | undefined;
  let moment = opening!;
  while (moment.y < end - 1) {
    await page.mouse.wheel(0, 120);
    await expect.poll(async () => page.evaluate(() => scrollY)).toBeGreaterThan(moment.y);
    [moment] = (await watch(page)) as [Moment];
    if (isAlone(moment, 'time')) [askedAtTime, atTime] = [[...asked], moment];
  }

  const loaded = () => watch(page).then(([now]) => scenes.filter((scene) => now!.scenes[scene].pictures.every(({ isLoaded }) => isLoaded)));
  await expect.poll(loaded, { message: 'every picture came' }).toEqual(scenes);
  const [closing] = await watch(page);
  expect(askedAtTime, 'the second page was on the screen').toBeDefined();
  expect(askedAtTime).toEqual(expect.arrayContaining(closing!.scenes.time.pictures.map(({ source }) => source)));
  const far = ['seaOfClouds', 'legends', 'road', 'castles'] as const;
  expect(outside(atTime!, far), 'outside the box while the second page shows').toEqual(far);
  for (const scene of ['seaOfClouds', 'legends'] as const) {
    for (const { source } of closing!.scenes[scene].pictures) {
      expect(asked).toContain(source);
      expect(askedAtTime, `${scene} waits while the second page shows`).not.toContain(source);
    }
  }
});

/** The pixels on and just below the valley whose colour fits: how many there are, and how far right their middle lies. */
async function pixelsOf(page: Page, box: Box, fits: (colour: Colour) => boolean) {
  const window = await look(page);
  // The path of the sun reaches below the picture.
  const found = [...placesIn({ ...box, height: box.height * 1.15 }, window)].filter(([x, y]) => fits(colourAt(window, x, y)));
  return { count: found.length, middle: (found.reduce((sum, [x]) => sum + x, 0) / found.length - box.x) / box.width };
}

/** Points on the drawn lines, in the coordinates of `lines.json`. */
const lines = {
  road: drawn.road.flatMap(({ visible }) => [...visible.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)])),
  // The castles cover the short ones on a small screen.
  castles: drawn.sightlines
    .filter(([x0, y0, x1, y1]) => Math.hypot(x1! - x0!, y1! - y0!) > 50)
    .flatMap(([x0, y0, x1, y1]) => [0.3, 0.5, 0.7].map((part) => [x0! + (x1! - x0!) * part, y0! + (y1! - y0!) * part])),
};

test('names and points on the pictures have an unbroken outline', async ({ page }) => {
  await open(page);
  // The lines of the drawing are dashed while they grow, and the letters would take that over from what is around them.
  const dashed = await page
    .locator('main svg :is(text, circle)')
    .evaluateAll((marks) => marks.filter((mark) => getComputedStyle(mark).strokeDasharray !== 'none').map((mark) => mark.textContent || 'a point'));
  expect(dashed).toEqual([]);
});

for (const { motion, valleys } of [
  { motion: 'no-preference', valleys: 3 },
  { motion: 'reduce', valleys: 1 },
] as const) {
  test(`the drawings follow the scroll position with motion: ${motion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await open(page);
    const stays = await staysOf(page);
    const boxIn = ({ scenes }: Moment, scene: Scene) => scenes[scene].pictures.find((picture) => shown(picture) > 0.1)!.box;

    const sun = [];
    for (const y of [stays.time.first, stays.time.middle, stays.time.last]) {
      const [moment] = await watch(page, [y]);
      sun.push((await pixelsOf(page, boxIn(moment!, 'time'), isRed)).middle);
    }
    // The valley is seen from the south.
    expect(sun[0], 'the sun starts in the east').toBeGreaterThan(0.65);
    expect(sun[1], 'the sun moves on').toBeLessThan(sun[0]! - 0.1);
    expect(sun[2], 'the sun sets in the west').toBeLessThan(Math.min(0.35, sun[1]! - 0.1));

    // The last page stays longer than the others, so its place is not in the middle of its stay.
    const placeOfCastles = stays.road.middle + (stays.road.middle - stays.time.middle) / 5;
    /** How many pixels fit when the scene has just come, when it is at its place, and when it is about to go. */
    const growthOf = async (scene: Scene, fits: (colour: Colour) => boolean) => {
      const counts = [];
      for (const y of [stays[scene].first, scene === 'castles' ? placeOfCastles : stays[scene].middle, stays[scene].last]) {
        const [moment] = await watch(page, [y]);
        counts.push((await pixelsOf(page, boxIn(moment!, scene), fits)).count);
      }
      return counts as [first: number, middle: number, last: number];
    };
    for (const scene of ['road', 'castles'] as const) {
      const [first, middle, last] = await growthOf(scene, isRed);
      expect(last, `the lines of ${scene} are there`).toBeGreaterThan(100);
      expect(first, `the lines of ${scene} grow`).toBeLessThan(last * 0.6);
      expect(middle, `the lines of ${scene} are complete at its place`).toBeGreaterThan(last * 0.99);
      const { x, y, width, height } = boxIn((await watch(page))[0]!, scene);
      const window = await look(page);
      const red = lines[scene].filter((point) => {
        const around = { x: x + (point[0]! / 1000) * width - 3, y: y + (point[1]! / 604.7) * height - 3, width: 7, height: 7 };
        return [...placesIn(around, window)].some(([column, row]) => isRed(colourAt(window, column, row)));
      });
      expect(red.length / lines[scene].length, `the lines of ${scene} are complete in the end`).toBeGreaterThan(scene === 'road' ? 0.95 : 0.7);
    }
    const [dark, middle, lit] = await growthOf('legends', (colour) => Math.min(...colour) > 200);
    // Twenty points; the names beside them are as light from the start.
    expect(lit - dark, 'the legends light up').toBeGreaterThan(400);
    expect(middle - dark, 'all of them at the place of the page').toBeGreaterThan((lit - dark) * 0.99);

    const asked: string[] = [];
    for (const moment of await watch(page, between(stays.blankMap.first, stays.blankMap.last, 20))) {
      const { pictures, labels } = moment.scenes.blankMap;
      const marks = labels.filter((label) => label.text === '?' && shown(label) > 0.5);
      expect(marks.length, 'a valley to find').toBeGreaterThan(0);
      const [x, y] = [marks[0]!.box.x - pictures[0]!.box.x, marks[0]!.box.y - pictures[0]!.box.y].map(Math.round);
      // Two show for a moment, while one gives way to the next.
      if (marks.length === 1 && asked.at(-1) !== `${x} ${y}`) asked.push(`${x} ${y}`);
    }
    expect(asked.length, 'valleys to find, one after the other').toBe(valleys);
  });
}

test('for who wants less motion, the valley jumps to its second place and the words stand still', async ({ page }) => {
  /** How many places the valley has on the way through the page, and how far the title of each scene moves while it shows. */
  const movesOf = async () => {
    const moments = await watch(page, between(0, await endOfScenes(page), 100));
    const valleys = moments.flatMap(({ scenes }) => Object.values(scenes).flatMap(({ pictures }) => pictures.filter((picture) => shown(picture) > 0.02)));
    const titles = scenes.map((scene) => {
      const heights = moments.map(({ scenes }) => scenes[scene].title).filter((title) => shown(title) > 0.02).map(({ box }) => box.y);
      return Math.max(...heights) - Math.min(...heights);
    });
    return { places: new Set(valleys.map(({ box }) => [box.x, box.y, box.width].map(Math.round).join(' '))).size, titles };
  };

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const still = await movesOf();
  expect(still.places).toBeLessThanOrEqual(2);
  expect(Math.max(...still.titles), 'the words stand still').toBeLessThan(1);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.reload();
  const moving = await movesOf();
  expect(Math.min(...moving.titles), 'the words move for everybody else').toBeGreaterThan(5);
  // On a phone the valley has the same place on the first page as on the others.
  if (page.viewportSize()!.width > 900) expect(moving.places, 'the valley glides for everybody else').toBeGreaterThan(4);
});
