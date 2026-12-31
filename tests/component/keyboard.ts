import type { Locator, Page } from '@playwright/test';

/** The key that goes to the next control of the page, or to the one before. */
export function tabKey(page: Page, backwards = false) {
  // As in Safari on a Mac, where Tab alone passes over buttons and links.
  const isSafari = page.context().browser()!.browserType().name() === 'webkit' && process.platform === 'darwin';
  return `${isSafari ? 'Alt+' : ''}${backwards ? 'Shift+' : ''}Tab`;
}

export async function tabTo(page: Page, target: Locator, backwards = false) {
  const key = tabKey(page, backwards);
  for (let presses = 0; presses < 100; presses++) {
    await page.keyboard.press(key);
    if (await target.evaluateAll((found) => found.includes(document.activeElement as HTMLElement))) return;
  }
  throw new Error(`${key} does not reach ${target}`);
}
