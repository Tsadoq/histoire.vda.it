import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { languages } from '../../src/languages';
import en from '../../src/texts/en.json' with { type: 'json' };
import fr from '../../src/texts/fr.json' with { type: 'json' };
import it from '../../src/texts/it.json' with { type: 'json' };

const texts = { it, fr, en };
const copyright = 'https://www.openstreetmap.org/copyright';
const smallPhone = { width: 360, height: 640 };

const credit = (page: Page) => page.getByRole('main').getByRole('link', { name: '© OpenStreetMap', exact: true });

async function box(target: Locator) {
  const { x, y, width, height } = (await target.boundingBox())!;
  return { left: x, top: y, right: x + width, bottom: y + height, width, height };
}
type Box = Awaited<ReturnType<typeof box>>;

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

for (const language of languages) {
  const address = `/${language}/noms-et-origines/`;

  for (const size of [undefined, smallPhone]) {
    test.describe(`the credit on the map of ${address}${size ? ` at ${size.width}x${size.height}` : ''}`, () => {
      if (size) test.use({ viewport: size });

      test.beforeEach(async ({ page }) => {
        await page.goto(address);
        await page.evaluate(() => document.fonts.ready);
        await expect(credit(page)).toBeVisible();
      });

      test('links to the copyright page, from a bottom corner of the map', async ({ page, browser }) => {
        await expect(credit(page)).toHaveAttribute('href', copyright);
        // It stands there also when the program of the map does not load.
        const withoutScripts = await browser.newPage({ javaScriptEnabled: false });
        await withoutScripts.goto(address);
        await expect(credit(withoutScripts)).toBeVisible();
        await withoutScripts.close();

        const link = await box(credit(page));
        const map = await box(page.getByRole('main'));
        const gaps = { bottom: map.bottom - link.bottom, side: Math.min(link.left - map.left, map.right - link.right) };
        for (const [edge, gap] of Object.entries(gaps)) {
          expect(gap, edge).toBeGreaterThanOrEqual(0);
          expect(gap, edge).toBeLessThanOrEqual(24);
        }
      });

      test('is large enough to press, and Tab reaches it', async ({ page, browserName }) => {
        const { width, height } = await box(credit(page));
        expect(width).toBeGreaterThanOrEqual(24);
        expect(height).toBeGreaterThanOrEqual(24);

        // As in Safari on a Mac, where Tab alone passes over links.
        const key = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
        const reached = () => credit(page).evaluate((element) => element === document.activeElement);
        for (let presses = 0; presses < 100 && !(await reached()); presses++) await page.keyboard.press(key);
        await expect(credit(page)).toBeFocused();
      });

      test('lies free of the frame, with nothing over it', async ({ page }) => {
        const link = await box(credit(page));
        const home = page.getByRole('link', { name: texts[language].frame.allPages, exact: true });
        expect(overlap(link, await box(home)), 'over "All pages"').toBe(false);
        expect(overlap(link, await box(page.getByRole('contentinfo'))), 'over the foot').toBe(false);

        const topmost = await credit(page).evaluate((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
        });
        expect(topmost).toBe(true);
      });

      test('can be read on an opaque plate, whatever the map shows', async ({ page }) => {
        // A colour with a transparent part, or none at all, is `rgba(…)`.
        await expect(credit(page)).toHaveCSS('background-color', /^rgb\(/);
        await expect(credit(page)).toHaveCSS('opacity', '1');

        const { passes } = await new AxeBuilder({ page })
          .include(`main a[href="${copyright}"]`)
          .withRules(['color-contrast'])
          .analyze();
        // Only a contrast that axe could judge, and found enough, is among the passes.
        expect(passes.map(({ id }) => id)).toEqual(['color-contrast']);
      });
    });
  }
}
