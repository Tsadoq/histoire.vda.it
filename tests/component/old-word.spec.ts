import { expect, test, type Page } from '@playwright/test';
import it from '../../src/texts/it.json' with { type: 'json' };
import { bundleStage } from './bundle';
import type * as Stage from './old-word.stage';

declare const stage: typeof Stage;

const text = it.names.card.oldWord;
const montClapier = { word: 'clapier', name: 'Mont Clapier', text };

let bundle: Awaited<ReturnType<typeof bundleStage>>;

test.beforeAll(async () => {
  bundle = await bundleStage('old-word.stage.ts');
});

/** Shows the component on a page of the site, whose font and styles it needs, and returns the letters of its first frame. */
async function open(page: Page, props: Stage.Props, narrow?: number) {
  await page.goto('/it/credits/');
  await page.addStyleTag({ content: bundle.css });
  await page.addScriptTag({ content: bundle.code });
  return show(page, props, narrow);
}

const show = (page: Page, props: Stage.Props, narrow?: number) =>
  page.evaluate(([props, narrow]) => stage.show(props, narrow), [props, narrow] as const);
const edgesOf = (page: Page) => page.evaluate(() => stage.edges());
const moveTo = (page: Page, share: number) => page.evaluate((share) => stage.moveTo(share), share);
const seen = (page: Page) => page.evaluate(() => stage.seen());
const countAnimations = (page: Page) => page.evaluate(() => stage.countAnimations());
const finish = (page: Page) => page.evaluate(() => stage.finish());
const colours = (page: Page) => page.evaluate(() => stage.colours());

/** The word that letters make; the spaces between them are not letters. */
const wordOf = (letters: { letter: string }[]) => letters.map(({ letter }) => letter).join('');

const expectSeen = (page: Page, name: string) =>
  expect.poll(async () => wordOf(await seen(page))).toBe(name.replaceAll(' ', ''));

const distance = (a: { left: number; top: number }, b: { left: number; top: number }) =>
  Math.hypot(a.left - b.left, a.top - b.top);

/** The sentence for screen readers. */
const sentence = (word: string, name: string) => text.replace('{word}', word).replace('{name}', name);

const expectSpoken = (page: Page, says: string) =>
  expect(page.locator('main > div')).toMatchAriaSnapshot(`
    - /children: equal
    - heading "${says}" [level=2]`);

// `lands` says for each letter of the old word which letter of the name it becomes, spaces not counted.
function testJourney({ lands, ...props }: { word: string; name: string; lands: (number | undefined)[] }) {
  test(`${props.word} turns letter by letter into ${props.name}`, async ({ page }) => {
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
}

// Too long for the card at full size, so its letters also grow on their way.
testJourney({
  word: 'Champ de saint Porcier',
  name: 'Champorcher',
  lands: [0, 1, 2, 3, 4, ...Array<undefined>(8), 5, 6, 7, undefined, 9, 10],
});

test('a name of several lines stands the same with an old word as without one', async ({ page }) => {
  const name = 'Col de Saint-Barthélemy';
  const plain = await open(page, { name, text });

  await open(page, { word: 'Barthélemy', name, text });
  await finish(page);
  await expectSeen(page, name);
  const places = await seen(page);
  for (const [at, letter] of plain.entries()) {
    expect(places[at]!.font).toBe(letter.font);
    // Letters that move apart from each other cannot be drawn as close as the font wants.
    expect(distance(places[at]!, letter), `letter ${at + 1}, ${letter.letter}`).toBeLessThan(8);
  }
});

test.describe('at every width the same', () => {
  test.skip(({ viewport }) => viewport!.width <= 860, 'tried on a wide screen');

  testJourney({ word: 'Verco\u0320za', name: 'Vercouzòt', lands: [0, 1, 2, 3, 4, 6, undefined] });
  // Taking each letter where it first fits would lose the "nzo" that both share.
  testJourney({ word: 'Reginzo', name: 'Corenzoni', lands: [2, 3, undefined, undefined, 4, 5, 6] });
  // The "A" of "Alpe" would fit too, but the word stands whole further on.
  testJourney({ word: 'arp', name: "Alpe d'Arp", lands: [6, 7, 8] });

  test('a name that is too long for a narrow card breaks and stays inside it', async ({ page }) => {
    const name = 'Valtournenche';
    const linesOf = (letters: { top: number }[]) => new Set(letters.map(({ top }) => top)).size;
    // What a window of 900 px leaves.
    const narrow = 270;
    expect(linesOf(await open(page, { name, text }, narrow))).toBe(2);

    expect(linesOf(await open(page, { word: 'vallistornenca', name, text }, narrow))).toBe(1);
    const before = await edgesOf(page);
    expect(before.seen).toBeLessThanOrEqual(before.space);
    await finish(page);
    await expectSeen(page, name);
    expect(linesOf(await seen(page))).toBe(2);
    const after = await edgesOf(page);
    expect(after.seen).toBeLessThanOrEqual(after.space);
  });

  test('the old word is red, can be read before it turns, and is gone within two seconds', async ({ page }) => {
    const start = await open(page, montClapier);
    expect(await colours(page)).toEqual(['rgb(200, 16, 46)']);
    const end = await page.evaluate(() => stage.endTime());
    expect(end).toBeLessThan(2000);
    expect(await moveTo(page, 500 / end)).toEqual(start);
    await moveTo(page, 1);
    expect(await colours(page)).toEqual(['rgb(29, 29, 31)']);
  });

  test('of several old words the first one is shown, and a screen reader says it once with the name', async ({
    page,
  }) => {
    const name = 'Torrent d’Arly';
    expect(wordOf(await open(page, { word: '*Arelliacum / *Ariliacum', name, text }))).toBe('Arelliacum');
    await expectSpoken(page, sentence('Arelliacum', name));
    await finish(page);
    await expectSeen(page, name);
    await expectSpoken(page, sentence('Arelliacum', name));

    for (const word of ['ran, ranc', 'ran + ranc', 'ran; ranc', 'ran (ranc)', 'ran [ranc]']) {
      await show(page, { word, name, text });
      await expectSpoken(page, sentence('ran', name));
    }
  });

  const longWord = 'Champ de saint Porciers';
  const still: { why: string; name: string; word?: string; says?: string; reducedMotion?: 'reduce' }[] = [
    { why: 'without an old word', name: 'Mont Clapier' },
    {
      why: 'with an old word of 23 letters',
      name: 'Champorcher',
      word: longWord,
      says: sentence(longWord, 'Champorcher'),
    },
    { why: 'with an old word that differs only in capitals and accents', name: 'Merioù', word: 'meriou / meryou' },
    { why: 'with an old word that begins with a bracket', name: 'Quart', word: '[ad] quartum [lapidem]' },
    {
      why: 'with reduced motion',
      name: 'Mont Clapier',
      word: 'clapier',
      says: sentence('clapier', 'Mont Clapier'),
      reducedMotion: 'reduce',
    },
  ];

  for (const { why, name, word, reducedMotion, says = name } of still) {
    test(`the name stands still ${why}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      expect(wordOf(await open(page, { word, name, text }))).toBe(name.replaceAll(' ', ''));
      expect(await countAnimations(page)).toBe(0);
      await expectSeen(page, name);
      await expectSpoken(page, says);
    });
  }

  test('a change elsewhere in the card does not start it again', async ({ page }) => {
    await open(page, montClapier);
    expect(await countAnimations(page)).toBeGreaterThan(0);
    await finish(page);
    await expectSeen(page, montClapier.name);

    expect(wordOf(await show(page, { ...montClapier }))).toBe('MontClapier');
    expect(await countAnimations(page)).toBe(0);
  });
});
