import { test } from '@playwright/test';
import type { Language } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { getState, openParts, setState, somePlaces } from './clouds';
import { expect, patience } from './map';

/** 4444 as each language writes it. */
const cervinos: [Language, typeof it.clouds.note, string][] = [
  ['it', it.clouds.note, '4.444'],
  ['fr', fr.clouds.note, '4\u00a0444'],
  ['en', en.clouds.note, '4,444'],
];

test('the note of a place gives its height, leads to its card and gives the focus back', async ({ page }) => {
  test.setTimeout(3 * patience);
  const [matterhorn, emilius] = somePlaces;
  const note = page.locator('section.place-note.card.glass');
  const nameOf = (name: string) => page.getByRole('button', { name, exact: true });
  const cervino = nameOf(matterhorn!.name);
  const openFrom = async (button: typeof cervino) => {
    // By key: WebKit does not give a button the focus when it is clicked.
    await button.press('Enter');
    await expect(note).toBeVisible();
    await expect.poll(() => note.evaluate((box) => box.contains(document.activeElement))).toBe(true);
  };
  const expectClosed = async () => {
    await expect(note).toHaveCount(0);
    expect((await getState(page)).place).toBeUndefined();
  };

  for (const [language, words, metres] of cervinos) {
    await test.step(language, async () => {
      await openParts(page, ['PlaceNote'], { language });
      await expect(note).toHaveCount(0);

      await openFrom(cervino);
      const height = words.height.replace('{height}', metres);
      await expect(note).toContainText(matterhorn!.name);
      await expect(note).toContainText(height);
      // The line above takes any kind of space, and each language has its own.
      expect(await note.textContent()).toContain(height);
      const link = note.getByRole('link', { name: words.card });
      const address = `/${language}/noms-et-origines/#nom=${matterhorn!.id}`;
      await expect(link).toHaveAttribute('href', address);

      // The clouds cover the place.
      await setState(page, { top: 4500 });
      await expect(note).toContainText(height);

      await note.getByRole('button', { name: words.close, exact: true }).click();
      await expectClosed();
      await expect(cervino).toBeFocused();

      await openFrom(cervino);
      await page.keyboard.press('Escape');
      await expectClosed();
      await expect(cervino).toBeFocused();

      await openFrom(cervino);
      // Whether the link opens a new tab or not, it is followed here in this one.
      await link.evaluate((link) => link.removeAttribute('target'));
      await link.click();
      await expect(page).toHaveURL(address);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await expect(page.getByRole('region', { name: matterhorn!.name, exact: true })).toBeVisible();
    });
  }

  await openParts(page, ['PlaceNote']);
  // Another name while a note is open: the focus goes back to the last one.
  await openFrom(cervino);
  await openFrom(nameOf(emilius!.name));
  await expect(note).toContainText(emilius!.name);
  await page.keyboard.press('Escape');
  await expectClosed();
  await expect(nameOf(emilius!.name)).toBeFocused();

  // Opened from somewhere else than a name, as by a tap on a point, the note leaves the focus where it is.
  const credit = page.locator('a.map-credit');
  await credit.focus();
  await setState(page, { place: matterhorn!.id });
  await expect(note).toContainText(matterhorn!.name);
  await expect(credit).toBeFocused();
  await page.keyboard.press('Escape');
  await expectClosed();
  await expect(credit).toBeFocused();

  // The same for a visitor who has left the note.
  await openFrom(cervino);
  await credit.focus();
  await page.keyboard.press('Escape');
  await expectClosed();
  await expect(credit).toBeFocused();

  // Another place while the focus is in the note: the way back stays.
  await openFrom(cervino);
  await setState(page, { place: emilius!.id });
  await expect(note).toContainText(emilius!.name);
  await page.keyboard.press('Escape');
  await expectClosed();
  await expect(cervino).toBeFocused();

  // The name is gone when its note closes, as when the clouds cover it: the map takes the focus.
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<canvas class="map" tabindex="0"></canvas>'));
  await openFrom(cervino);
  await cervino.evaluate((button) => button.remove());
  await page.keyboard.press('Escape');
  await expectClosed();
  await expect(page.locator('canvas.map')).toBeFocused();

  // With the text on the clouds open as well, Escape closes that first and the note next.
  await openParts(page, ['Explanation', 'PlaceNote']);
  const { button, text: words } = it.clouds.explanation;
  const explain = page.getByRole('button', { name: button, exact: true });
  const text = page.getByText(words, { exact: true });
  const link = note.getByRole('link', { name: it.clouds.note.card });
  const escapeFrom = async (target: typeof text) => {
    await target.focus();
    await page.keyboard.press('Escape');
    await expect(text).toBeHidden();
    await expect(explain).toHaveAttribute('aria-expanded', 'false');
    await expect(note).toBeVisible();
  };

  await openFrom(cervino);
  await explain.click();
  await escapeFrom(text);
  await expect(explain).toBeFocused();

  await explain.click();
  // From outside the text, the focus stays where it is.
  await escapeFrom(link);
  await expect(link).toBeFocused();
  await page.keyboard.press('Escape');
  await expectClosed();
  await expect(cervino).toBeFocused();
});
