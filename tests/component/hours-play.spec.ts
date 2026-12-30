import { expect, test, type Page } from '@playwright/test';
import data from '../../public/data/hours/aosta.json' with { type: 'json' };
import { bestMoment, inSentence, momentOf, readDay, sunAt, sunText } from '../../src/hours/sun';
import type { Place } from '../../src/hours/types';
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { getFrame, getState, goToPeak, openParts, setState } from './hours';

const aosta = data as Place;
// The number of an hour peak in the order of the sun, as the state has it: Mont Emilius, then Becca di Nona.
const numberOf = (id: string) => aosta.hourPeaks.findIndex((peak) => peak.id === id);
const [emiliusNumber, beccaNumber] = [numberOf('vda-01160'), numberOf('vda-00156')];
const [emilius, becca] = [aosta.hourPeaks[emiliusNumber]!, aosta.hourPeaks[beccaNumber]!];
const hour = 3_600_000;
const morning = momentOf('2026-06-21', 9 * 60);

const passageOn = (day: string, peak: number) => readDay(day, aosta).passages[peak]!;
/** How far the sun of a moment stands beside the column of a peak, in degrees. */
const beside = (moment: number, { bearing }: { bearing: number }) => Math.abs(sunAt(moment, aosta).bearing - bearing);

/** A sun time as a French sentence has it. */
const inFrench = (sunTime: number) => inSentence('fr', sunText(sunTime));

const noteOf = (page: Page) => page.locator('.note');
const titleOf = (page: Page, { name }: { name: string }) => noteOf(page).getByRole('heading', { name });
/** The share of the bar that is filled: the width of what is in it, as painted. */
const filled = (page: Page) =>
  noteOf(page)
    .locator('.bar')
    .evaluate((bar) => bar.firstElementChild!.getBoundingClientRect().width / bar.getBoundingClientRect().width);

/** Runs the clock of the page until something holds, for at most so many milliseconds. */
async function runUntil(page: Page, what: string, holds: () => Promise<boolean>, atMost: number) {
  for (let run = 0; run < atMost; run += 100) {
    if (await holds()) return;
    await page.clock.runFor(100);
  }
  expect(await holds(), what).toBe(true);
}

test('the sun stops, explains and goes on', async ({ page }) => {
  const { note: words, notes, play } = it.hours;
  const start = page.getByRole('button', { name: play.start, exact: true });
  const stop = page.getByRole('button', { name: play.stop, exact: true });
  const step = page.getByRole('button', { name: play.step, exact: true });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install({ time: morning });
  await openParts(page, ['Play', 'Note'], { state: { moment: morning, facing: 100 } });
  // From here on the time of the page passes only when the test says so.
  await page.clock.pauseAt(morning + 60_000);

  await start.click();
  await page.clock.runFor(500);
  const under = await getState(page);
  expect(under.playing).toBe(true);
  expect(under.facing).toBeUndefined();
  expect(under.moment).toBeGreaterThan(morning);
  expect(under.moment).toBeLessThan(passageOn('2026-06-21', emiliusNumber).moment);
  await expect(stop).toBeVisible();

  // Looking around does not stop the play.
  await setState(page, { facing: 120 });
  await page.clock.runFor(200);
  expect(await getState(page)).toMatchObject({ playing: true, facing: 120 });
  expect((await getState(page)).moment).toBeGreaterThan(under.moment);

  // A long frame, as after a hidden tab, counts as a short one: the sun does not leap.
  const { moment: unleapt } = await getState(page);
  await page.clock.fastForward(5000);
  const leap = (await getState(page)).moment - unleapt;
  expect(leap).toBeGreaterThan(0);
  expect(leap).toBeLessThan(10 * 60_000);

  // The sun stops over the first peak and the note explains its name.
  await runUntil(page, 'the note of Mont Emilius opens', () => titleOf(page, emilius).isVisible(), 15_000);
  const stopped = await getState(page);
  expect(stopped).toMatchObject({ playing: true, note: { peak: emiliusNumber, pauses: true } });
  expect(beside(stopped.moment, emilius)).toBeLessThan(0.05);
  await expect(noteOf(page)).toContainText(notes.aosta['vda-01160']);
  await expect(noteOf(page)).toContainText(words.above.replace('{time}', sunText(passageOn('2026-06-21', emiliusNumber).sunTime)));
  await expect(noteOf(page).getByRole('button', { name: words.goOn, exact: true })).toBeVisible();
  await expect(noteOf(page).getByRole('link', { name: words.card })).toHaveAttribute('href', '/it/noms-et-origines/#nom=vda-01160');

  // The note stands by its peak: over all the names, and beside the column of this one, which is now in the middle.
  await setState(page, { facing: emilius.bearing });
  const scene = (await page.locator('.scene').boundingBox())!;
  const card = (await noteOf(page).boundingBox())!;
  const { names } = await getFrame(page);
  expect(card.y + card.height - scene.y).toBeLessThan(Math.min(...names.flatMap((name) => (name ? [name.top] : []))));
  expect(Math.abs(card.x - scene.x - names[emiliusNumber]!.x)).toBeLessThan(60);

  // The bar fills while the sun waits.
  await expect(noteOf(page).locator('.bar')).toBeVisible();
  await page.clock.runFor(1500);
  const early = await filled(page);
  await page.clock.runFor(1500);
  const later = await filled(page);
  expect(early).toBeGreaterThan(0.05);
  expect(later).toBeGreaterThan(early);
  expect(later).toBeLessThan(0.9);
  expect((await getState(page)).moment).toBe(stopped.moment);

  // A long frame does not fill the bar either.
  const unfilled = await filled(page);
  await page.clock.fastForward(60_000);
  await expect(titleOf(page, emilius)).toBeVisible();
  const filledByLeap = (await filled(page)) - unfilled;
  expect(filledByLeap).toBeGreaterThan(0);
  expect(filledByLeap).toBeLessThan(0.05);

  // Under a mouse the bar waits.
  await titleOf(page, emilius).hover();
  const held = await filled(page);
  await page.clock.runFor(20_000);
  await expect(titleOf(page, emilius)).toBeVisible();
  expect(await filled(page)).toBeCloseTo(held, 2);
  expect((await getState(page)).moment).toBe(stopped.moment);

  // Without the mouse it goes on from where it was, and the full bar closes the note.
  await page.mouse.move(1, 1);
  await page.clock.runFor(200);
  await expect(titleOf(page, emilius)).toBeVisible();
  expect(await filled(page)).toBeLessThan(held + 0.1);
  // The bar closes a note that holds the focus, which goes back to what had it before the note opened.
  await noteOf(page).getByRole('link', { name: words.card }).focus();
  let last = 0;
  await runUntil(
    page,
    'the note closes by itself',
    async () => {
      if (!(await titleOf(page, emilius).isVisible())) return true;
      last = await filled(page);
      return false;
    },
    8000,
  );
  expect(last).toBeGreaterThan(0.95);
  await expect(stop).toBeFocused();

  // The sun goes on to the second peak.
  await runUntil(page, 'the note of Becca di Nona follows', () => titleOf(page, becca).isVisible(), 5000);
  const second = await getState(page);
  expect(second).toMatchObject({ playing: true, note: { peak: beccaNumber, pauses: true } });
  expect(beside(second.moment, becca)).toBeLessThan(0.05);

  // The button of the note closes it at once, and the play goes on. From the keyboard: a click focuses no button in WebKit.
  await noteOf(page).getByRole('button', { name: words.goOn, exact: true }).press('Enter');
  await expect(titleOf(page, becca)).toBeHidden();
  await expect(stop).toBeFocused();
  await page.clock.runFor(500);
  expect((await getState(page)).playing).toBe(true);
  expect((await getState(page)).moment).toBeGreaterThan(second.moment);

  // A new moment from outside stops the play, on the way ...
  await setState(page, { moment: morning });
  await page.clock.runFor(2000);
  expect(await getState(page)).toMatchObject({ playing: false, moment: morning });
  await expect(start).toBeVisible();

  // ... and while the sun waits.
  await start.click();
  await runUntil(page, 'the note of Mont Emilius opens again', () => titleOf(page, emilius).isVisible(), 15_000);
  await setState(page, { moment: morning });
  await page.clock.runFor(15_000);
  expect(await getState(page)).toMatchObject({ playing: false, moment: morning });
  await expect(titleOf(page, emilius)).toBeHidden();
  await expect(titleOf(page, becca)).toBeHidden();
  await expect(start).toBeVisible();

  // Stopped while the sun waits, the note stays, without its bar.
  await start.click();
  await runUntil(page, 'the note of Mont Emilius opens to be stopped', () => titleOf(page, emilius).isVisible(), 15_000);
  const { moment: waiting } = await getState(page);
  await stop.click();
  await page.clock.runFor(15_000);
  expect(await getState(page)).toMatchObject({ playing: false, moment: waiting, note: { peak: emiliusNumber, pauses: false } });
  await expect(titleOf(page, emilius)).toBeVisible();
  await expect(noteOf(page).locator('.bar')).toBeHidden();
  await expect(start).toBeVisible();
  expect(errors).toEqual([]);
  await setState(page, { moment: morning });

  // Reduced motion, asked for during the play, ends it.
  await start.click();
  await page.clock.runFor(500);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(step).toBeVisible();
  const stilled = await getState(page);
  expect(stilled.playing).toBe(false);
  await page.clock.runFor(2000);
  expect((await getState(page)).moment).toBe(stilled.moment);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(start).toBeVisible();
  await setState(page, { moment: morning });

  // The button that plays also stops.
  await start.click();
  await page.clock.runFor(500);
  await stop.click();
  const halted = await getState(page);
  expect(halted.playing).toBe(false);
  expect(halted.moment).toBeGreaterThan(morning);
  await page.clock.runFor(2000);
  expect((await getState(page)).moment).toBe(halted.moment);
  await expect(start).toBeVisible();

  // The play closes a note that a tap opened, and leaves its peak behind.
  await goToPeak(page, beccaNumber);
  await expect(titleOf(page, becca)).toBeVisible();
  const tapped = (await getState(page)).moment;
  await start.click();
  await page.clock.runFor(500);
  await expect(titleOf(page, becca)).toBeHidden();
  expect((await getState(page)).moment).toBeGreaterThan(tapped);

  // A new place from outside stops the play too.
  await setState(page, { place: 'chatillon' });
  const moved = await getState(page);
  await page.clock.runFor(2000);
  expect(await getState(page)).toMatchObject({ playing: false, place: 'chatillon', moment: moved.moment });
  await expect(start).toBeVisible();
  expect(errors).toEqual([]);
});

test('a tap opens the note', { tag: '@phone' }, async ({ page }) => {
  const { note: words, notes, play, hourWords } = fr.hours;
  const close = noteOf(page).getByRole('button', { name: words.close, exact: true });
  const link = noteOf(page).getByRole('link', { name: words.card });
  await page.clock.install({ time: morning });
  await openParts(page, ['Play', 'Note'], { language: 'fr', state: { moment: morning } });
  await page.clock.runFor(100);
  // They stand for what was tapped, and for another control, in parts that are not on the stage.
  await page.evaluate(() => {
    for (const id of ['opener', 'elsewhere']) {
      document.body.append(Object.assign(document.createElement('button'), { id, textContent: id }));
    }
  });
  const opener = page.locator('#opener');
  const elsewhere = page.locator('#elsewhere');
  await opener.focus();

  await goToPeak(page, beccaNumber);
  await expect(titleOf(page, becca)).toBeInViewport({ ratio: 1 });
  const there = await getState(page);
  expect(there).toMatchObject({ playing: false, note: { peak: beccaNumber, pauses: false } });
  expect(beside(there.moment, becca)).toBeLessThan(0.05);
  await expect(noteOf(page)).toContainText(notes.aosta['vda-00156']);
  await expect(noteOf(page)).toContainText(words.above.replace('{time}', inFrench(passageOn('2026-06-21', beccaNumber).sunTime)));
  await expect(link).toHaveAttribute('href', '/fr/noms-et-origines/#nom=vda-00156');
  await expect(link).toBeInViewport({ ratio: 1 });
  await expect(close).toBeInViewport({ ratio: 1 });
  // Without a bar, and it stays.
  await expect(noteOf(page).locator('.bar')).toBeHidden();
  await page.clock.runFor(15_000);
  await expect(titleOf(page, becca)).toBeVisible();

  await link.focus();
  await page.keyboard.press('Escape');
  await expect(titleOf(page, becca)).toBeHidden();
  await expect(opener).toBeFocused();

  await goToPeak(page, beccaNumber);
  await close.click();
  await expect(titleOf(page, becca)).toBeHidden();
  // On a phone that is turned after a note was open, the empty box of the note has a height. It takes no tap there.
  await page.setViewportSize({ width: 844, height: 700 });
  const turned = (await noteOf(page).boundingBox())!;
  expect(turned.height).toBeGreaterThan(0);
  // The shares of that height at which a tap reaches the note, or nothing on the screen.
  const taken = await page.evaluate(
    ({ x, y, width, height }) =>
      [0.1, 0.5, 0.9].filter((share) => {
        const hit = document.elementFromPoint(x + width / 2, y + height * share);
        return !hit || hit.closest('.note');
      }),
    turned,
  );
  expect(taken).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });

  // The focus also goes back when the button closes a note that holds it.
  await opener.focus();
  await goToPeak(page, beccaNumber);
  await close.focus();
  await page.keyboard.press('Enter');
  await expect(titleOf(page, becca)).toBeHidden();
  await expect(opener).toBeFocused();

  // Escape leaves the focus where the visitor has moved it.
  await goToPeak(page, beccaNumber);
  await elsewhere.focus();
  await page.keyboard.press('Escape');
  await expect(titleOf(page, becca)).toBeHidden();
  await expect(elsewhere).toBeFocused();

  // What opened the note may be gone: then the play button gets the focus.
  await opener.focus();
  await goToPeak(page, beccaNumber);
  await expect(titleOf(page, becca)).toBeVisible();
  await opener.evaluate((button) => button.remove());
  await link.focus();
  await page.keyboard.press('Escape');
  await expect(titleOf(page, becca)).toBeHidden();
  await expect(page.getByRole('button', { name: play.start, exact: true })).toBeFocused();

  // How the hour compares on the chosen day: on the best day of the year the name is exact, in December the mountain hides the sun.
  await setState(page, { moment: bestMoment(becca, aosta, 2026) });
  await goToPeak(page, beccaNumber);
  await expect(noteOf(page)).toContainText(words.exact.replace('{at}', hourWords['11'].at));
  await setState(page, { moment: momentOf('2026-12-21', 9 * 60) });
  await goToPeak(page, beccaNumber);
  const behind = words.behind.replace('{time}', inFrench(passageOn('2026-12-21', beccaNumber).sunTime));
  await expect(noteOf(page)).toContainText(behind);
  // The match above takes any space. With an ordinary one a line could end inside the time.
  expect(await noteOf(page).locator('.proof').textContent()).toBe(behind);

  // With reduced motion, on a page opened so. Its data has Becca di Nona higher than the sun ever stands.
  const hidden = aosta.hourPeaks.map((peak) => (peak.id === becca.id ? { ...peak, angle: 80 } : peak));
  await page.route('**/data/hours/aosta.json', (route) => route.fulfill({ json: { ...aosta, hourPeaks: hidden } }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openParts(page, ['Play', 'Note'], { language: 'fr', state: { moment: morning, facing: 100 } });
  await page.clock.runFor(100);
  const step = page.getByRole('button', { name: play.step, exact: true });

  // One hour further, and there it stays.
  await step.click();
  await page.clock.runFor(10_000);
  expect(await getState(page)).toMatchObject({ playing: false, moment: morning + hour });
  await expect(noteOf(page).getByRole('heading')).toBeHidden();
  await step.click();
  await step.click();
  // Each of them keeps the direction of view.
  expect(await getState(page)).toMatchObject({ moment: morning + 3 * hour, facing: 100 });

  // Mont Emilius comes before the next hour is over.
  await step.click();
  await expect(titleOf(page, emilius)).toBeVisible();
  const first = await getState(page);
  expect(first).toMatchObject({ playing: false, note: { peak: emiliusNumber, pauses: false } });
  expect(beside(first.moment, emilius)).toBeLessThan(0.05);
  await expect(noteOf(page).locator('.bar')).toBeHidden();
  await page.clock.runFor(15_000);
  await expect(titleOf(page, emilius)).toBeVisible();
  expect((await getState(page)).moment).toBe(first.moment);

  // Then Becca di Nona, and after the last peak an hour again.
  await step.click();
  await expect(titleOf(page, becca)).toBeVisible();
  const last = await getState(page);
  expect(beside(last.moment, becca)).toBeLessThan(0.05);
  await step.click();
  await expect(titleOf(page, becca)).toBeHidden();
  expect((await getState(page)).moment).toBe(last.moment + hour);

  // The hour of the name is not enough for "exact": the sun must also pass above the peak.
  await setState(page, { moment: bestMoment(becca, aosta, 2026) });
  await goToPeak(page, beccaNumber);
  await expect(noteOf(page)).toContainText(words.behind.replace('{time}', inFrench(becca.hour)));
});
