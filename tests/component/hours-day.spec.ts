import { expect, test, type Locator, type Page } from '@playwright/test';
import aosta from '../../public/data/hours/aosta.json' with { type: 'json' };
import chatillon from '../../public/data/hours/chatillon.json' with { type: 'json' };
import { dayOf, momentOf } from '../../src/hours/sun';
import italian from '../../src/texts/it.json' with { type: 'json' };
import { getState, goToPeak, openParts, setState } from './hours';
import { tabTo } from './keyboard';
import { pixelsOf } from './map';

const texts = italian.hours;
const parts = ['Times', 'HourPeaks', 'Days', 'Slider'] as const;

// A new release of the dataset may spell a name anew, so a peak is found by its id.
const numberOf = (place: typeof aosta, id: string) => place.hourPeaks.findIndex((peak) => peak.id === id);
const nameOf = (place: typeof aosta, id: string) => place.hourPeaks[numberOf(place, id)]!.name;
const becca = nameOf(aosta, 'vda-00156');

const at = (day: string, clock: string) => momentOf(day, minutesOf(clock));
function minutesOf(time: string) {
  const [hours, minutes] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
}

/** A text of the page as a pattern. A hole that is not given takes a time, which the pattern captures. */
function pattern(template: string, holes: Record<string, string> = {}) {
  const exactly = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const source = template.split(/\{(\w+)\}/).map((piece, number) => {
    if (number % 2 === 0) return exactly(piece);
    return holes[piece] === undefined ? '(\\d{1,2}:\\d\\d)' : exactly(holes[piece]);
  });
  return new RegExp(source.join(''));
}

/** Waits until the element holds the text, with each of its times within 2 minutes of the expected one. */
async function near(element: Locator, text: RegExp, ...expected: string[]) {
  await expect
    .poll(async () => {
      const whole = await element.textContent();
      const found = whole?.match(text)?.slice(1);
      // On a failure the message shows what stands there.
      if (!found) return whole;
      return found.map((time, number) =>
        Math.abs(minutesOf(time) - minutesOf(expected[number]!)) <= 2 ? expected[number] : time,
      );
    })
    .toEqual(expected);
}

const anyTime = /(\d{1,2}:\d\d)/;
/** The element that holds one of the two times with its label, and not the other one. */
const timeWith = (page: Page, label: string, other: string) =>
  page.locator('.times *').filter({ hasText: label }).filter({ hasNotText: other }).filter({ hasText: anyTime }).last();
const clockTime = (page: Page) => timeWith(page, texts.times.clock, texts.times.sun);
const sunTime = (page: Page) => timeWith(page, texts.times.sun, texts.times.clock);
const shown = async (element: Locator) => (await element.textContent())?.match(anyTime)?.[1];
const clockShows = (page: Page, time: string) => expect.poll(() => shown(clockTime(page))).toBe(time);

const dayNow = async (page: Page) => dayOf((await getState(page)).moment);
const slider = (page: Page) => page.getByRole('slider', { name: texts.slider.label });

/**
 * Types 10 October 2027 into the date field, part by part, and leaves the field. Day and month read the same, so their
 * order, which differs between the browsers, does not matter.
 */
async function typeTenthOfOctober(page: Page, field: Locator) {
  const isWebKit = page.context().browser()!.browserType().name() === 'webkit';
  await field.focus();
  for (const [number, part] of ['10', '10', '2027'].entries()) {
    // WebKit does not go on to the next part by itself.
    if (number && isWebKit) await page.keyboard.press('ArrowRight');
    await page.keyboard.type(part);
  }
  await tabTo(page, slider(page));
}

/**
 * For points of the day, as shares of its length, whether the slider looks there other than early in the night.
 * What marks the hours of sun may be on the track or beside it, so the whole height of the slider counts.
 */
async function marked(page: Page, ...shares: number[]) {
  const picture = await page.locator('.hours .slider').screenshot({ animations: 'disabled', scale: 'css' });
  const { data, width, height } = await pixelsOf(`data:image/png;base64,${picture.toString('base64')}`);
  const column = (share: number) => {
    const x = Math.round(share * (width - 1));
    return Array.from({ length: height }, (_, y) => {
      const start = (y * width + x) * 3;
      return [...data.subarray(start, start + 3)];
    }).flat();
  };
  const night = column(0.12);
  return shares.map((share) => column(share).some((value, number) => Math.abs(value - night[number]!) > 16));
}

test('a day changes everything that depends on it', async ({ page }) => {
  // The buttons take the day in the year of the present.
  await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'));
  // Such as that of a day read from an emptied field.
  const faults: Error[] = [];
  page.on('pageerror', (fault) => faults.push(fault));
  // The day on the screen is of another year.
  await openParts(page, [...parts], { state: { moment: at('2026-06-01', '14:37'), facing: 200 } });
  const address = page.url();

  const times = page.locator('.times');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const [december, equinox, june] = [texts.days.december, texts.days.equinox, texts.days.june].map(button);
  const other = page.getByLabel(texts.days.other);
  const pressed = async (...expected: boolean[]) => {
    for (const [number, day] of [december!, equinox!, june!].entries()) {
      await expect(day).toHaveAttribute('aria-pressed', String(expected[number]));
    }
  };
  const peaks = page.locator('.hour-peaks button');
  const nona = peaks.filter({ hasText: becca });
  const nameSays = (hour: '10' | '11' | '12') => pattern(texts.hourPeaks.name, { hour: texts.hourWords[hour].name });
  const sunAbove = pattern(texts.hourPeaks.sun);
  const sunBehind = pattern(texts.hourPeaks.sunBehind);
  const light = pattern(texts.times.light);
  const lightWithGaps = pattern(texts.times.lightWithGaps);

  await december!.click();
  await near(nona, sunBehind, '9:42');
  await expect(nona).toContainText(nameSays('11'));
  // A screen reader reads what stands on the button.
  await expect(nona).toHaveAccessibleName(sunBehind);
  await expect(peaks).toHaveCount(2);
  await expect(peaks.first()).toContainText(nameOf(aosta, 'vda-01160'));
  await expect(peaks.first()).toContainText(nameSays('10'));
  await near(peaks.first(), sunBehind, '9:17');
  await near(times, light, '11:02', '15:48');
  await expect(times).toContainText(texts.times.onPlace);
  await clockShows(page, '14:37');
  expect(await dayNow(page)).toBe('2027-12-21');
  expect((await getState(page)).facing).toBeUndefined();
  await expect(other).toHaveValue('2027-12-21');
  await pressed(true, false, false);

  await june!.click();
  await near(nona, sunAbove, '11:03');
  await near(times, light, '6:45', '19:41');
  await clockShows(page, '14:37');
  expect(await dayNow(page)).toBe('2027-06-21');
  await pressed(false, false, true);

  await equinox!.click();
  await near(nona, sunAbove, '10:22');
  await near(times, light, '6:58', '17:54');
  await clockShows(page, '14:37');
  expect(await dayNow(page)).toBe('2027-03-20');
  await expect(other).toHaveValue('2027-03-20');
  await pressed(false, true, false);

  // An emptied field, and the years that the field holds while somebody types "2027", are no days yet.
  for (const unfinished of ['', '0002-10-05', '0020-10-05', '0202-10-05']) await other.fill(unfinished);
  await clockShows(page, '14:37');
  expect(await dayNow(page)).toBe('2027-03-20');
  // A new drawing, as the play brings, leaves what somebody is typing.
  await setState(page, { moment: at('2027-03-20', '14:37') });
  await expect(other).toHaveValue('0202-10-05');
  await other.fill('2027-10-05');
  await near(nona, sunAbove, '10:15');
  await near(times, light, '8:14', '18:25');
  await clockShows(page, '14:37');
  expect(await dayNow(page)).toBe('2027-10-05');
  await pressed(false, false, false);

  // Typed by hand, the field holds other days on the way, some in January, where 18:30 is night.
  await setState(page, { moment: at('2027-10-04', '18:30') });
  await clockShows(page, '18:30');
  await typeTenthOfOctober(page, other);
  await expect.poll(() => dayNow(page)).toBe('2027-10-10');
  await clockShows(page, '18:30');
  await expect(other).toHaveValue('2027-10-10');

  // A clock time at which it is night on the new day gives way to midday.
  await setState(page, { moment: at('2027-06-21', '22:00') });
  await december!.click();
  await clockShows(page, '12:00');
  await setState(page, { moment: at('2027-06-21', '22:00') });
  await other.fill('2027-12-05');
  await clockShows(page, '12:00');
  expect(await dayNow(page)).toBe('2027-12-05');
  // A sun that is up but behind a mountain makes no night.
  await setState(page, { moment: at('2027-06-21', '9:00') });
  await december!.click();
  await clockShows(page, '9:00');
  await expect(times).toContainText(texts.times.behindMountain);

  for (const [clock, line] of [
    ['7:40', texts.times.beforeSunrise],
    ['17:15', texts.times.afterSunset],
    ['22:00', texts.times.night],
  ] as const) {
    await setState(page, { moment: at('2027-12-21', clock) });
    await expect(times).toContainText(line);
  }

  // The slider marks the hours of sun of the day: from 11:02 to 15:48 in December, from 6:45 to 19:41 in June.
  await setState(page, { moment: at('2027-12-21', '23:00') });
  await expect.poll(() => marked(page, 0.35, 0.56, 0.88)).toEqual([false, true, false]);
  await setState(page, { moment: at('2027-06-21', '23:00') });
  await expect.poll(() => marked(page, 0.35, 0.56, 0.88)).toEqual([true, true, false]);

  // The button of an hour peak takes the sun over that peak.
  await setState(page, { moment: at('2027-12-21', '14:37'), facing: 200 });
  await nona.click();
  await near(sunTime(page), anyTime, '9:42');
  await near(clockTime(page), anyTime, '10:10');
  expect(await getState(page)).toMatchObject({ note: { peak: numberOf(aosta, 'vda-00156'), pauses: false } });
  expect((await getState(page)).facing).toBeUndefined();
  const peak = { peak: texts.peaksInSentence['vda-00156'] };
  await expect(times).toContainText(pattern(texts.times.behindPeak, peak));
  // A wide screen has room for the whole sentence also while the note is open.
  await expect(times.getByText(pattern(texts.times.behindPeak, peak))).toBeVisible();
  await expect(times.getByText(light)).toBeVisible();
  const asNamed = pattern(texts.times.asNamed, { itIs: texts.hourWords['11'].itIs });
  await june!.click();
  await nona.click();
  await expect(times).toContainText(pattern(texts.times.abovePeak, peak));
  await expect(times).not.toContainText(asNamed);
  // On 1 June the sun is over the peak at 11:00.
  await other.fill('2027-06-01');
  await nona.click();
  await expect(times).toContainText(asNamed);

  // Another place: at Châtillon mountains break the day in December, with no sun from 13:17 to 13:54.
  await setState(page, { place: 'chatillon', moment: at('2027-12-21', '23:00') });
  await near(times, lightWithGaps, '9:35', '14:16');
  await expect(peaks).toHaveCount(1);
  await expect(peaks).toContainText(nameOf(chatillon, 'vda-00124'));
  await expect(peaks).toContainText(nameSays('12'));
  await near(peaks, sunBehind, '12:54');
  await expect.poll(() => marked(page, 0.5, 0.566, 0.88)).toEqual([true, false, false]);
  await june!.click();
  await near(times, light, '7:06', '19:24');

  expect(page.url()).toBe(address);
  expect(faults).toEqual([]);
});

test('the slider moves the sun with the keyboard alone', { tag: '@phone' }, async ({ page }) => {
  await openParts(page, [...parts], { state: { moment: at('2027-12-21', '12:00'), facing: 200 } });
  const address = page.url();
  /** The slider says the two times that are on the screen. */
  const speaksBoth = () =>
    expect(async () => {
      const [clock, sun] = [await shown(clockTime(page)), await shown(sunTime(page))];
      expect(await slider(page).getAttribute('aria-valuetext', { timeout: 1000 })).toBe(
        texts.slider.value.replace('{clock}', clock!).replace('{sun}', sun!),
      );
    }).toPass({ timeout: 5000 });

  const hoursOfSun = page.locator('.times').getByText(pattern(texts.times.light));
  await clockShows(page, '12:00');
  await near(sunTime(page), anyTime, '11:31');
  await speaksBoth();
  await expect(hoursOfSun).toBeVisible();

  await tabTo(page, slider(page));
  for (let presses = 0; presses < 10; presses++) await page.keyboard.press('ArrowRight');
  await clockShows(page, '12:10');
  await near(sunTime(page), anyTime, '11:41');
  await expect(clockTime(page)).toBeInViewport();
  await expect(sunTime(page)).toBeInViewport();
  await speaksBoth();
  // The slider moves the sun and leaves the view where the visitor has turned it.
  expect((await getState(page)).facing).toBe(200);

  // It goes on from a moment that another part has set.
  await setState(page, { moment: at('2027-12-21', '15:00') });
  await clockShows(page, '15:00');
  await page.keyboard.press('ArrowLeft');
  await clockShows(page, '14:59');
  await speaksBoth();

  // It covers the whole day, also the one with 25 hours.
  await setState(page, { moment: at('2027-10-31', '12:00') });
  await clockShows(page, '12:00');
  await page.keyboard.press('End');
  await clockShows(page, '23:59');
  expect(await dayNow(page)).toBe('2027-10-31');
  await speaksBoth();
  await page.keyboard.press('Home');
  await clockShows(page, '0:00');
  expect(await dayNow(page)).toBe('2027-10-31');

  // On 28 March the clocks have no 2:30: one step after 1:59 it is 3:00, and the day ends at 23:59 too.
  await setState(page, { moment: at('2027-03-28', '1:59') });
  await clockShows(page, '1:59');
  await page.keyboard.press('ArrowRight');
  await clockShows(page, '3:00');
  await speaksBoth();
  await page.keyboard.press('End');
  await clockShows(page, '23:59');
  expect(await dayNow(page)).toBe('2027-03-28');

  // The date field takes a day typed by hand here too.
  await setState(page, { moment: at('2027-10-04', '18:30') });
  await clockShows(page, '18:30');
  await typeTenthOfOctober(page, page.getByLabel(texts.days.other));
  await expect.poll(() => dayNow(page)).toBe('2027-10-10');
  await clockShows(page, '18:30');

  // On the small sky the open note takes the place of the sentence.
  await goToPeak(page, numberOf(aosta, 'vda-00156'));
  const abovePeak = pattern(texts.times.abovePeak, { peak: texts.peaksInSentence['vda-00156'] });
  const onThePeak = page.locator('.times').getByText(abovePeak);
  await expect(page.locator('.times')).toContainText(abovePeak);
  expect((await getState(page)).note).toBeDefined();
  await expect(onThePeak).toBeHidden();
  await expect(hoursOfSun).toBeHidden();
  // Without the note there is room for the line on the peak only.
  await setState(page, { note: undefined });
  await expect(onThePeak).toBeVisible();
  await expect(hoursOfSun).toBeHidden();

  expect(page.url()).toBe(address);
});
