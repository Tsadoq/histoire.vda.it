import { expect, test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { bundleStage } from './bundle';
import type * as Stage from './old-word.stage';

declare const stage: typeof Stage;

const text = it.names.card.oldWord;

let bundle: Awaited<ReturnType<typeof bundleStage>>;

test.beforeAll(async () => {
  bundle = await bundleStage('old-word.stage.ts');
});

/** Shows the component on a page of the site, whose font and styles it needs, and returns the letters of its first frame. */
async function open(page: Page, props: Stage.Props) {
  await page.goto('/it/credits/');
  await page.addStyleTag({ content: bundle.css });
  await page.addScriptTag({ content: bundle.code });
  return show(page, props);
}

const show = (page: Page, props: Stage.Props) => page.evaluate((props) => stage.show(props), props);
const edgesOf = (page: Page) => page.evaluate(() => stage.edges());
const moveTo = (page: Page, share: number) => page.evaluate((share) => stage.moveTo(share), share);
const seen = (page: Page) => page.evaluate(() => stage.seen());
const finish = (page: Page) => page.evaluate(() => stage.finish());

/** The word that letters make; the spaces between them are not letters. */
const wordOf = (letters: { letter: string }[]) => letters.map(({ letter }) => letter).join('');

const soft = expect.configure({ soft: true });

const expectSeen = (page: Page, name: string, check = expect) =>
  check.poll(async () => wordOf(await seen(page))).toBe(name.replaceAll(' ', ''));

const distance = (a: { left: number; top: number }, b: { left: number; top: number }) =>
  Math.hypot(a.left - b.left, a.top - b.top);

/** The sentence for screen readers. */
const sentence = (word: string, name: string) => text.replace('{word}', word).replace('{name}', name);

const expectSpoken = (page: Page, says: string) =>
  expect.soft(page.locator('main > div')).toMatchAriaSnapshot(`
    - /children: equal
    - heading "${says}" [level=2]`);

test('an old word turns letter by letter into the name; of several the first, which a screen reader says once with it', async ({ page, context }) => {
  test.slow();
  // In a page of its own, and softly, so that a fault here does not hide those below.
  await test.step('of several old words the first one is shown, and a screen reader says it once with the name', async () => {
    const tab = await context.newPage();
    const name = 'Torrent d’Arly';
    expect.soft(wordOf(await open(tab, { word: '*Arelliacum / *Ariliacum', name, text }))).toBe('Arelliacum');
    await expectSpoken(tab, sentence('Arelliacum', name));
    await finish(tab);
    await expectSeen(tab, name, soft);
    await expectSpoken(tab, sentence('Arelliacum', name));

    for (const word of ['ran, ranc', 'ran + ranc', 'ran; ranc', 'ran (ranc)', 'ran [ranc]']) {
      await show(tab, { word, name, text });
      await expectSpoken(tab, sentence('ran', name));
    }
    await tab.close();
  });

  await test.step('an old word turns letter by letter into the name', async () => {
    // Too long for the card at full size, so its letters also grow on their way.
    const props = { word: 'Champ de saint Porcier', name: 'Champorcher' };
    // For each letter of the old word the letter of the name that it becomes, spaces not counted.
    const lands = [0, 1, 2, 3, 4, ...Array<undefined>(8), 5, 6, 7, undefined, 9, 10];
    const start = await open(page, { ...props, text });
    expect(wordOf(start)).toBe(props.word.replaceAll(' ', ''));
    const edges = await edgesOf(page);
    expect(edges.seen).toBeLessThanOrEqual(edges.space);

    const steps = [];
    for (let step = 1; step < 40; step++) steps.push({ old: await moveTo(page, step / 40), all: await seen(page) });
    const end = await moveTo(page, 0.999);
    const allAtEnd = await seen(page);
    await finish(page);
    await expectSeen(page, props.name);
    const name = await seen(page);

    expect(start[0]!.height, 'the old word is not larger than the name').toBeLessThan(name[0]!.height + 1);
    const landing = lands.filter((target) => target !== undefined);
    expect(allAtEnd.length, 'only letters of the name are left at the end').toBeLessThanOrEqual(
      name.length + landing.length,
    );

    for (const [at, target] of lands.entries()) {
      if (target === undefined) continue;
      const goal = name[target]!;
      const letter = `letter ${at + 1}, ${start[at]!.letter}`;
      expect(distance(end[at]!, goal), `${letter}, ends on its letter of the name`).toBeLessThan(2);
      expect(Math.abs(end[at]!.height - goal.height), `${letter}, ends as large as in the name`).toBeLessThan(1);
      const way = distance(start[at]!, goal);
      if (way < 10) continue;
      const between = steps.filter(({ old }) => {
        const left = distance(old[at]!, goal) / way;
        return left > 0.02 && left < 0.98;
      });
      expect(between.length, `${letter}, is seen on its way`).toBeGreaterThan(0);
      const twice = between.filter(
        ({ old, all }) =>
          distance(old[at]!, goal) > 10 &&
          all.some((other) => other.letter === goal.letter && distance(other, goal) < 0.5),
      );
      expect(twice.length, `${letter}, is not in the name before it arrives`).toBe(0);
    }
  });
});
