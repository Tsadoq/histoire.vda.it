import { expect, test, type Page } from '@playwright/test';
import type { Language } from '../../src/languages';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

type Scene = keyof typeof it.home.pages;
const scenes = Object.keys(it.home.pages) as Scene[];
const pages: Record<string, typeof it.home.pages> = { it: it.home.pages, fr: fr.home.pages };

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
  pictures: Part[];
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

const dotsOf = (page: Page) => page.getByRole('navigation', { name: it.home.scenes, exact: true, includeHidden: true });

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
              pictures: pictures.map(partOf),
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

for (const [where, tag, language] of [
  ['on a desktop', undefined, 'it'],
  ['on a phone', '@phone', 'fr'],
] as const) {
  test(`the valley is whole at every scroll position ${where}`, { tag }, async ({ page }) => {
    await open(page, language);
    const { width } = page.viewportSize()!;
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
          if (picture.box.width < width * 0.45) report(`valley of ${scene} small`);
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
    expect(report).toEqual([]);
  });
}

test('the eight pages stand one below the other on a phone held sideways, too low for words and valley together', { tag: '@phone' }, async ({ page }) => {
  const width = 568;
  await page.setViewportSize({ width, height: 320 });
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

  // They belong to pages that change in one place, and would lie over these.
  for (const extra of [dotsOf(page), page.getByRole('main').getByText(it.home.scroll, { exact: true })]) {
    await expect(extra).toHaveCount(1);
    await expect(extra).toBeHidden();
  }
});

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
  expect(moving.places, 'the valley glides for everybody else').toBeGreaterThan(4);
});

/** Waits until the page has stood still for a quarter of a second. */
const settle = (page: Page) =>
  page.evaluate(async () => {
    let last = scrollY;
    for (let still = 0; still < 15; ) {
      await new Promise(requestAnimationFrame);
      still = scrollY === last ? still + 1 : 0;
      last = scrollY;
    }
  });

/** Checks that the visitor sees the words of `scene`, whole, and the title of no other. Returns the scroll position. */
async function expectScene(page: Page, scene: Scene) {
  const [moment] = await watch(page);
  const words = scenes.filter((other) => shown(moment!.scenes[other].title) > 0.01);
  expect(words, 'the pages whose words show').toEqual([scene]);
  const { title, text, button, isButtonOnTop } = moment!.scenes[scene];
  for (const [name, part] of Object.entries({ title, text, button })) {
    expect(part.share, `${name} of ${scene} is whole`).toBeGreaterThan(0.99);
    expect(part.opacity, `${name} of ${scene} shows`).toBeGreaterThan(0.7);
  }
  expect(isButtonOnTop, `the button of ${scene} takes the click`).toBe(true);
  return moment!.y;
}

/** The scroll position at which each scene is at its place, and how far it is from one to the next. */
async function placesOf(page: Page) {
  const stays = await staysOf(page);
  // The first page and the last stay longer on one side of their place.
  const distance = (stays.road.middle - stays.time.middle) / 5;
  return { distance, places: scenes.map((_, index) => Math.max(0, stays.time.middle + (index - 1) * distance)) };
}

test('a screen reader finds the buttons of all pages wherever the visitor has scrolled to, and each dot and its address lead to their page', async ({ page, context }) => {
  test.slow();
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('a screen reader finds the buttons of all pages from wherever the visitor has scrolled to', async () => {
    const tab = await context.newPage();
    await open(tab);
    await watch(tab, [await endOfScenes(tab)]);
    const main = tab.getByRole('main');
    const { names, time, seaOfClouds, ...unbuilt } = it.home.pages;
    for (const { title, button } of [names, time, seaOfClouds]) {
      // Two of them have the same words.
      await expect.soft(main.locator('.scene').filter({ hasText: title }).getByRole('link', { name: button, exact: true }), title).toHaveCount(1);
    }
    for (const { title, button } of Object.values(unbuilt)) {
      await expect.soft(main.getByRole('button', { name: `${title} ${button}` }), title).toHaveCount(1);
    }
    await tab.close();
  });

  await test.step('each dot leads to its page, and so does its address', async () => {
    await open(page);
    const { distance, places } = await placesOf(page);
    await watch(page, [0]);
    const dots = dotsOf(page).getByRole('link');
    await expect(dots).toHaveCount(scenes.length);

    const expectPlace = async (scene: Scene) => {
      await settle(page);
      const y = await expectScene(page, scene);
      expect(Math.abs(y - places[scenes.indexOf(scene)]!) / distance, `${scene} is at its place`).toBeLessThan(0.1);
    };
    for (const scene of ['legends', 'names', 'castles', 'time', 'seaOfClouds', 'road', 'blankMap', 'fourThousanders'] as const) {
      await dots.nth(scenes.indexOf(scene)).click();
      await expectPlace(scene);
    }

    // As a visitor who kept the address or got it from somebody.
    const address = await dots.nth(scenes.indexOf('legends')).evaluate((dot: HTMLAnchorElement) => dot.href);
    await page.goto('about:blank');
    await page.goto(address);
    await expectPlace('legends');
  });
});
