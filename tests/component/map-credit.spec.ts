import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import fr from '../../src/texts/fr.json' with { type: 'json' };

const address = '/fr/noms-et-origines/';
const copyright = 'https://www.openstreetmap.org/copyright';

const credit = (page: Page) => page.getByRole('main').getByRole('link', { name: '© OpenStreetMap', exact: true });

async function box(target: Locator) {
  const { x, y, width, height } = (await target.boundingBox())!;
  return { left: x, top: y, right: x + width, bottom: y + height, width, height };
}
type Box = Awaited<ReturnType<typeof box>>;

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('the credit links to the copyright page from a bottom corner of the map, and can be read and reached', async ({ page, browser, browserName }) => {
  await page.goto(address);
  await page.evaluate(() => document.fonts.ready);
  await expect(credit(page)).toHaveAttribute('href', copyright);

  const link = await box(credit(page));
  const map = await box(page.getByRole('main'));
  const gaps = { bottom: map.bottom - link.bottom, side: Math.min(link.left - map.left, map.right - link.right) };
  for (const [edge, gap] of Object.entries(gaps)) {
    expect(gap, edge).toBeGreaterThanOrEqual(0);
    expect(gap, edge).toBeLessThanOrEqual(24);
  }
  expect(Math.min(link.width, link.height), 'large enough to press').toBeGreaterThanOrEqual(24);

  const home = page.getByRole('link', { name: fr.frame.allPages, exact: true });
  expect(overlap(link, await box(home)), 'over "All pages"').toBe(false);
  expect(overlap(link, await box(page.getByRole('contentinfo'))), 'over the foot').toBe(false);
  // Nothing lies over it.
  await credit(page).click({ trial: true });

  // A colour with a transparent part, or none at all, is `rgba(…)`.
  await expect(credit(page)).toHaveCSS('background-color', /^rgb\(/);
  await expect(credit(page)).toHaveCSS('opacity', '1');
  const { passes } = await new AxeBuilder({ page })
    .include(`main a[href="${copyright}"]`)
    .withRules(['color-contrast'])
    .analyze();
  // Only a contrast that axe could judge, and found enough, is among the passes.
  expect(passes.map(({ id }) => id)).toEqual(['color-contrast']);

  // As in Safari on a Mac, where Tab alone passes over links.
  const key = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
  const reached = () => credit(page).evaluate((element) => element === document.activeElement);
  for (let presses = 0; presses < 100 && !(await reached()); presses++) await page.keyboard.press(key);
  await expect(credit(page)).toBeFocused();

  // It stands there also when the program of the map does not load.
  const withoutScripts = await browser.newPage({ javaScriptEnabled: false });
  await withoutScripts.goto(address);
  await expect(credit(withoutScripts)).toBeVisible();
  await withoutScripts.close();
});
