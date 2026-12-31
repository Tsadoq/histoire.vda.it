import { expect, test, type Locator, type Page } from '@playwright/test';
import { languages } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };
import { expectNothingTooWide } from './card';
import { openParts } from './clouds';
import { tabTo } from './keyboard';

const texts = { it, fr, en };

/**
 * In place of what the column holds besides this part: the slider and a button below the title, about as high as what
 * they stand for, and a button where the note lies. Each button shows how often it was clicked. WebKit focuses a pressed
 * button only if it has a `tabindex`.
 */
const addOthers = (page: Page) =>
  page.locator('.clouds-panel h1').evaluate((title) => {
    title.insertAdjacentHTML(
      'afterend',
      '<div class="cloud-top" style="height: 130px"><input type="range" style="width: 100%; height: 44px"><button tabindex="0" style="width: 44px">0</button></div>',
    );
    document.querySelector('.clouds-side')!.insertAdjacentHTML('beforeend', '<button tabindex="0" style="height: 60px">0</button>');
    for (const button of document.querySelectorAll('.cloud-top button, .clouds-side > button')) {
      button.addEventListener('click', () => (button.textContent = String(Number(button.textContent) + 1)));
    }
  });

/** Fails when the control is not wholly on the screen, or something lies over a part of it. */
async function expectUncovered(control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  const covering = await control.evaluate((control) => {
    const { left, right, top, bottom, width, height } = control.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    return [[x, y], [left + 8, y], [right - 8, y], [x, top + 3], [x, bottom - 3]]
      .map(([x, y]) => document.elementFromPoint(x!, y!))
      .filter((found) => !control.contains(found))
      .map((found) => found?.outerHTML.slice(0, 80));
  });
  expect(covering).toEqual([]);
}

test('how a sea of clouds forms shows only on request and closes again', { tag: '@phone' }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });

  for (const language of languages) {
    await test.step(language, async () => {
      const words = texts[language].clouds.explanation;
      await openParts(page, ['Explanation'], { language });
      await addOthers(page);

      const button = page.getByRole('button', { name: words.button, exact: true });
      const cross = page.getByRole('button', { name: words.close, exact: true });
      const text = page.getByText(words.text, { exact: true });
      const slider = page.locator('.cloud-top input');
      const spoken = () => page.locator('body').ariaSnapshot();
      const beginning = words.text.split(' ').slice(0, 4).join(' ');

      const expectClosed = async () => {
        await expect(text).toBeHidden();
        await expect(cross).toBeHidden();
        await expect(button).toHaveAttribute('aria-expanded', 'false');
        // What has no height counts as hidden above, and a screen reader still reads it.
        expect(await spoken()).not.toContain(beginning);
      };
      const expectOpen = async () => {
        await expect(text).toBeVisible();
        await expect(button).toHaveAttribute('aria-expanded', 'true');
      };
      const open = async () => {
        await button.click();
        await expectOpen();
      };

      await expect(button).toBeVisible();
      await expectClosed();

      await open();
      expect(await spoken()).toContain(beginning);
      await text.click();
      await expect(text).toBeVisible();
      // Closing at the start of a press above the text would move the control away from under the finger.
      for (const other of [page.locator('.cloud-top button'), page.locator('.clouds-side > button')]) {
        const before = await other.boundingBox();
        await other.click({ delay: 100 });
        await expect(other).toHaveText('1');
        await expectOpen();
        expect(await other.boundingBox()).toEqual(before);
      }
      await slider.fill('70');
      await expectOpen();
      // Escape gives the focus back to the button only from within this part.
      await page.keyboard.press('Escape');
      await expectClosed();
      await expect(slider).toBeFocused();

      await open();
      // From elsewhere than the button, so that the focus has to be brought back.
      await cross.focus();
      await page.keyboard.press('Escape');
      await expectClosed();
      await expect(button).toBeFocused();

      await open();
      await cross.click();
      await expectClosed();
      await expect(button).toBeFocused();

      await open();
      await page.mouse.click(317, 3);
      await expectClosed();

      await open();
      await page.locator('.map-credit').focus();
      await expectClosed();

      await open();
      await button.click();
      await expectClosed();

      // As long as the text may get, in the words of this language.
      await open();
      const own = words.text.split(/\s+/);
      const long = Array.from({ length: 90 }, (_, at) => own[at % own.length]!);
      const paragraph = (await text.elementHandle())!;
      await paragraph.evaluate((paragraph, words) => {
        const marked = (word: string, end: string) => Object.assign(document.createElement('span'), { id: end, textContent: word });
        paragraph.replaceChildren(marked(words[0]!, 'first-word'), ` ${words.slice(1, -1).join(' ')} `, marked(words.at(-1)!, 'last-word'));
      }, long);
      const whole = page.getByText(long.join(' '), { exact: true });

      await expectNothingTooWide(page.locator('.explanation'));
      await expectUncovered(slider);
      await expectUncovered(button);
      await cross.click({ trial: true });
      // Read to the end and back by keys. A script could also scroll what only hides what does not fit.
      await cross.focus();
      await tabTo(page, whole, true);
      for (const [key, word] of [['End', '#last-word'], ['Home', '#first-word']] as const) {
        await page.keyboard.press(key);
        await expect(page.locator(word)).toBeInViewport({ ratio: 1 });
      }
    });
  }
});
